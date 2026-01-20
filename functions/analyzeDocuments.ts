import { createClientFromRequest } from "npm:@base44/sdk@0.8.6";
import OpenAI from "npm:openai@4.73.1";
import JSZip from 'npm:jszip@3.10.1';

const openai = new OpenAI({
  apiKey: Deno.env.get("OpenAI_API_Key"),
});

const MODEL = "gpt-4o";
const MAX_OUTPUT_TOKENS = 6000;
const VS_EXPIRE_DAYS = 1;
const POLL_INTERVAL_MS = 1500;
const POLL_TIMEOUT_MS = 4 * 60 * 1000;

async function downloadAndExtractWordFile(zipUrl, tdoc) {
  try {
    const zipResponse = await fetch(zipUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    
    if (!zipResponse.ok) {
      throw new Error(`Failed to download zip: ${zipResponse.status}`);
    }
    
    const zipBuffer = await zipResponse.arrayBuffer();
    const zip = await JSZip.loadAsync(zipBuffer);
    
    // Find .docx file
    for (const [fileName, file] of Object.entries(zip.files)) {
      const lowerName = fileName.toLowerCase();
      
      if (file.dir || lowerName.includes('__macosx') || lowerName.startsWith('.')) {
        continue;
      }
      
      if (lowerName.endsWith('.docx')) {
        const wordBuffer = await file.async('nodebuffer');
        return { buffer: wordBuffer, fileName: `${tdoc}.docx` };
      }
    }
    
    throw new Error('No .docx file found in zip');
  } catch (error) {
    console.error(`Error extracting Word file for ${tdoc}:`, error);
    return null;
  }
}

async function pollVectorStoreReady(vectorStoreId) {
  const start = Date.now();
  while (true) {
    const vs = await openai.beta.vectorStores.retrieve(vectorStoreId);
    const status = vs.status;
    const inProgress = vs.file_counts?.in_progress ?? 0;
    const failed = vs.file_counts?.failed ?? 0;

    if (status === "completed" && inProgress === 0) {
      if (failed > 0) {
        throw new Error(`Vector store ready but ${failed} file(s) failed ingestion`);
      }
      return vs;
    }

    if (Date.now() - start > POLL_TIMEOUT_MS) {
      throw new Error(`Timed out waiting for vector store ingestion. status=${status}`);
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

async function safeCleanup({ vectorStoreId, fileIds }) {
  if (vectorStoreId) {
    try { await openai.beta.vectorStores.del(vectorStoreId); } catch (_) {}
  }
  if (Array.isArray(fileIds)) {
    for (const id of fileIds) {
      try { await openai.files.del(id); } catch (_) {}
    }
  }
}

Deno.serve(async (req) => {
  let vectorStoreId = null;
  const uploadedFileIds = [];

  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const { documents } = await req.json();
    if (!documents || !Array.isArray(documents) || documents.length === 0) {
      return Response.json(
        { success: false, error: "No documents provided for analysis" },
        { status: 400 }
      );
    }

    console.log(`Downloading and uploading ${documents.length} Word document(s)...`);

    // Download and upload each Word file
    for (const doc of documents) {
      const tdoc = doc.tdoc || "UnknownTDoc";
      const zipUrl = doc.file_url;
      
      if (!zipUrl) {
        console.warn(`No file_url for ${tdoc}, skipping`);
        continue;
      }

      const wordFile = await downloadAndExtractWordFile(zipUrl, tdoc);
      
      if (!wordFile) {
        console.warn(`Could not extract Word file for ${tdoc}, skipping`);
        continue;
      }

      const blob = new Blob([wordFile.buffer], { 
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" 
      });
      const file = new File([blob], wordFile.fileName, { 
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" 
      });

      const uploaded = await openai.files.create({
        file,
        purpose: "assistants",
      });

      uploadedFileIds.push(uploaded.id);
      console.log(`Uploaded ${tdoc} as ${uploaded.id}`);
    }

    console.log(`Uploaded ${uploadedFileIds.length} file(s). Creating vector store...`);

    // Create vector store with uploaded files
    const vectorStore = await openai.beta.vectorStores.create({
      name: `tdoc-compare-${Date.now()}`,
      file_ids: uploadedFileIds,
      expires_after: { anchor: "last_active_at", days: VS_EXPIRE_DAYS },
    });

    vectorStoreId = vectorStore.id;

    // Wait for ingestion to complete
    await pollVectorStoreReady(vectorStoreId);
    console.log(`Vector store ready: ${vectorStoreId}`);

    // Create assistant with file_search
    const assistant = await openai.beta.assistants.create({
      model: MODEL,
      instructions: `You are an expert at analyzing technical documents and identifying commonalities and differences between proposals from different companies.

CRITICAL CITATION RULE:
- Every claim you make MUST cite the TDoc name and source.
- Use this format: [TDoc_Name from Source]

TASK:
1) Compare ideas proposed by each Source (company).
2) Identify ALL key commonalities across companies; list the companies that share each view.
3) Identify ALL key differences (unique/conflicting/opposing proposals); specify which company holds which view.
4) Attribute every finding to company names.
5) Provide precise citations for every claim.

FORMAT:
- Markdown
- Sections: "Commonalities" and "Differences"
- Use tables where helpful`,
      tools: [{ type: "file_search" }],
      tool_resources: {
        file_search: {
          vector_store_ids: [vectorStoreId]
        }
      }
    });

    // Create thread and add message with file attachments
    const thread = await openai.beta.threads.create();
    
    await openai.beta.threads.messages.create(thread.id, {
      role: "user",
      content: `Analyze and compare all ${documents.length} documents. Identify commonalities and differences across all companies.`,
      attachments: uploadedFileIds.map(id => ({
        file_id: id,
        tools: [{ type: "file_search" }]
      }))
    });

    let run = await openai.beta.threads.runs.create(thread.id, {
      assistant_id: assistant.id
    });

    // Poll for completion
    const runStart = Date.now();
    while (run.status === "queued" || run.status === "in_progress") {
      if (Date.now() - runStart > POLL_TIMEOUT_MS) {
        throw new Error("Run timed out");
      }
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      run = await openai.beta.threads.runs.retrieve(thread.id, run.id);
    }

    if (run.status !== "completed") {
      console.error(`Run failed. Status: ${run.status}, Last error:`, run.last_error);
      throw new Error(`Run failed with status: ${run.status}. ${run.last_error?.message || ''}`);
    }

    // Get messages
    const messages = await openai.beta.threads.messages.list(thread.id);
    const assistantMessage = messages.data.find(m => m.role === "assistant");
    const analysis = assistantMessage?.content[0]?.text?.value || "";

    // Cleanup
    await openai.beta.assistants.del(assistant.id).catch(() => {});
    await safeCleanup({ vectorStoreId, fileIds: uploadedFileIds });
    vectorStoreId = null;

    console.log('Analysis completed successfully');

    return Response.json({
      success: true,
      analysis: analysis.trim(),
      annotations: []
    });
  } catch (error) {
    console.error("Analysis error:", error);

    // Cleanup on error
    await safeCleanup({ vectorStoreId, fileIds: uploadedFileIds });

    return Response.json(
      { success: false, error: error?.message ?? String(error) },
      { status: 500 }
    );
  }
});