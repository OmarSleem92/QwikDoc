import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import JSZip from 'npm:jszip@3.10.1';
import mammoth from 'npm:mammoth@1.8.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { zipUrl, tdoc } = await req.json();

    if (!zipUrl) {
      return Response.json({ 
        success: false, 
        error: "Missing zip URL" 
      });
    }

    console.log(`Attempting to download: ${zipUrl}`);

    // Download the zip file
    let zipResponse;
    try {
      zipResponse = await fetch(zipUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0'
        }
      });
      
      if (!zipResponse.ok) {
        console.error(`Download failed with status: ${zipResponse.status}`);
        return Response.json({
          success: false,
          error: `Unable to download document. Server returned ${zipResponse.status}. The file may not exist at this location.`
        });
      }
    } catch (fetchError) {
      console.error('Fetch error:', fetchError);
      return Response.json({
        success: false,
        error: `Failed to download document: ${fetchError.message}`
      });
    }

    console.log('Download successful, reading zip...');

    // Get the zip file as array buffer
    const zipBuffer = await zipResponse.arrayBuffer();
    
    console.log(`Zip file size: ${zipBuffer.byteLength} bytes`);

    // Load and extract zip file using JSZip
    let wordFileBuffer = null;
    let wordFileName = null;

    try {
      const zip = await JSZip.loadAsync(zipBuffer);
      
      console.log('Zip contents:', Object.keys(zip.files));
      
      // Find Word document (.doc or .docx)
      for (const [fileName, file] of Object.entries(zip.files)) {
        const lowerName = fileName.toLowerCase();
        
        // Skip directories and system files
        if (file.dir || lowerName.includes('__macosx') || lowerName.startsWith('.')) {
          continue;
        }
        
        // Check for old .doc format (not supported)
        if (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx')) {
          console.log(`Found unsupported .doc file: ${fileName}`);
          return Response.json({
            success: false,
            skipped: true,
            error: `Document is in old .doc format (Word 97-2003) which is not supported`,
            fileName: fileName
          });
        }
        
        if (lowerName.endsWith('.docx')) {
          console.log(`Found Word file: ${fileName}`);
          wordFileName = fileName;
          wordFileBuffer = await file.async('nodebuffer');
          break;
        }
      }

      if (!wordFileBuffer) {
        const fileList = Object.keys(zip.files).filter(f => !zip.files[f].dir).join(', ');
        console.error('No Word document found. Files in zip:', fileList);
        
        return Response.json({
          success: false,
          error: `No Word document found in the zip file. Files found: ${fileList || 'none'}`
        });
      }

    } catch (extractError) {
      console.error('Extract error:', extractError);
      return Response.json({
        success: false,
        error: `Failed to extract zip file: ${extractError.message}`
      });
    }

    console.log('Converting Word document to HTML...');

    // Convert Word document to HTML
    let htmlContent;
    try {
      const result = await mammoth.convertToHtml({ 
        buffer: wordFileBuffer 
      });
      
      htmlContent = result.value;
      
      if (result.messages && result.messages.length > 0) {
        console.log('Conversion warnings:', result.messages);
      }

      console.log(`Conversion successful. HTML length: ${htmlContent.length}`);

    } catch (conversionError) {
      console.error('Conversion error:', conversionError);
      return Response.json({
        success: false,
        error: `Failed to convert Word document: ${conversionError.message}`
      });
    }

    return Response.json({
      success: true,
      content: htmlContent,
      fileName: wordFileName
    });

  } catch (error) {
    console.error('Unexpected error:', error);
    return Response.json({ 
      success: false,
      error: error.message 
    }, { status: 500 });
  }
});