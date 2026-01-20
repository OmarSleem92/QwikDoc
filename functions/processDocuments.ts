import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import * as XLSX from 'npm:xlsx@0.18.5';

Deno.serve(async (req) => {
  console.log('=== processDocuments function started ===');
  try {
    const base44 = createClientFromRequest(req);

    // --- Auth check ---
    let user;
    try {
      user = await base44.auth.me();
    } catch (authError) {
      console.error('Auth error:', authError);
      return Response.json({ success: false, error: 'Authentication failed' }, { status: 401 });
    }
    if (!user) {
      return Response.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    // --- Parse body ---
    let body;
    try {
      body = await req.json();
    } catch (jsonError) {
      console.error('JSON parse error:', jsonError);
      return Response.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const { sessionId, ftpUrl, agendaItem } = body;
    if (!ftpUrl || !agendaItem) {
      console.error('Missing parameters:', { ftpUrl: !!ftpUrl, agendaItem: !!agendaItem });
      return Response.json({
        success: false,
        error: "Missing required parameters: FTP URL and Agenda Item are required"
      });
    }

    console.log('Processing FTP URL:', ftpUrl);
    console.log('Agenda Item:', agendaItem);

    // --- Normalize URL (must be http/https, not ftp://) ---
    let baseUrl = String(ftpUrl).trim();
    if (!/^https?:\/\//i.test(baseUrl)) {
      return Response.json({
        success: false,
        error: `Unsupported protocol in URL: ${baseUrl}. Please use an https:// directory like https://www.3gpp.org/ftp/.../Docs`
      }, { status: 400 });
    }
    if (!baseUrl.endsWith('/')) baseUrl += '/';

    // --- Fetch directory listing ---
    console.log('Fetching directory listing...');
    const dirResponse = await fetch(baseUrl, {
      headers: {
        // Browser-like UA improves compatibility with some servers
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
      }
    });
    if (!dirResponse.ok) {
      console.error('Directory fetch failed:', dirResponse.status, dirResponse.statusText);
      return Response.json({
        success: false,
        error: `Unable to access directory ${baseUrl} (status ${dirResponse.status}).`
      }, { status: dirResponse.status });
    }

    const dirContent = await dirResponse.text();
    const setCookie = dirResponse.headers.get('set-cookie') ?? '';
    console.log('Directory content length:', dirContent.length);
    console.log('Directory sample:', dirContent.substring(0, 500));

    // --- Find .xlsx file in directory ---
    let excelFileUrl = null;
    
    // Try multiple regex patterns to find .xlsx files
    const patterns = [
      /<a\s+[^>]*href=["']([^"']*\.xlsx)["']/gi,  // href="file.xlsx"
      /<a\s+[^>]*href=([^\s>]*\.xlsx)/gi,         // href=file.xlsx (no quotes)
      />([^<]*\.xlsx)</gi,                        // >filename.xlsx<
      /([a-zA-Z0-9_\-\.]+\.xlsx)/gi               // any .xlsx filename
    ];

    for (const pattern of patterns) {
      const matches = [...dirContent.matchAll(pattern)];
      if (matches.length > 0) {
        const fileName = matches[0][1];
        console.log('Found Excel filename:', fileName, 'using pattern:', pattern.toString());
        excelFileUrl = fileName.startsWith('http') ? fileName : new URL(fileName, baseUrl).href;
        console.log('Excel URL:', excelFileUrl);
        break;
      }
    }

    if (!excelFileUrl) {
      console.log('No .xlsx files found in directory HTML');
      console.log('Directory content preview:', dirContent.substring(0, 1500));
      return Response.json({
        success: false,
        error: "No Excel file found. Please verify the URL or the presence of an Excel file in the directory."
      });
    }

    // --- Optional HEAD probe (detect 403 early) ---
    try {
      const headResponse = await fetch(excelFileUrl, {
        method: 'HEAD',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
          'Referer': baseUrl,
          ...(setCookie ? { 'Cookie': setCookie } : {})
        }
      });
      console.log('HEAD status:', headResponse.status);
      if (headResponse.status === 403) {
        return Response.json({
          success: false,
          error: `Access forbidden (403) by server for ${excelFileUrl}. Likely requires Referer, cookies, or authentication.`
        }, { status: 403 });
      }
    } catch (e) {
      console.warn('HEAD request failed, continuing to GET:', e.message);
    }

    // --- Download Excel file with Referer and optional cookies ---
    console.log('Downloading Excel file from:', excelFileUrl);
    let arrayBuffer;
    try {
      const excelResponse = await fetch(excelFileUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
          'Accept': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,*/*',
          'Accept-Language': 'en-US,en;q=0.9',
          'Cache-Control': 'no-cache',
          'Referer': baseUrl,
          ...(setCookie ? { 'Cookie': setCookie } : {})
          // If your environment requires auth, add one of:
          // 'Authorization': `Basic ${btoa(`${username}:${password}`)}`,
          // 'Authorization': `Bearer ${token}`,
        }
      });

      if (!excelResponse.ok) {
        console.error('Excel download failed:', excelResponse.status, excelResponse.statusText);
        return Response.json({
          success: false,
          error: `Unable to download Excel file from ${excelFileUrl} (status ${excelResponse.status}). The file may require authentication or be restricted.`
        }, { status: excelResponse.status });
      }

      arrayBuffer = await excelResponse.arrayBuffer();
      console.log('Downloaded, size:', arrayBuffer.byteLength, 'bytes');
      if (arrayBuffer.byteLength === 0) {
        return Response.json({ success: false, error: "Excel file is empty" });
      }
    } catch (e) {
      console.error('Excel fetch error:', e);
      return Response.json({ success: false, error: `Download failed: ${e.message}` });
    }

    // --- Parse workbook ---
    const workbook = XLSX.read(new Uint8Array(arrayBuffer), {
      type: 'array',
      sheetRows: 5000
    });
    if (!workbook.SheetNames || !workbook.SheetNames[0]) {
      return Response.json({ success: false, error: "No sheets found" });
    }
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    console.log('Parsed', data.length, 'rows');
    if (data.length === 0) {
      return Response.json({ success: false, error: "Excel file is empty" });
    }

    // --- Column discovery (hardened exact-first, then includes) ---
    const columns = Object.keys(data[0]);
    console.log('Available columns:', columns);
    const findColumn = (terms) => {
      const lowerMap = new Map(columns.map(c => [c.toLowerCase(), c]));
      // exact match first
      for (const term of terms) {
        const exact = lowerMap.get(term.toLowerCase());
        if (exact) return exact;
      }
      // fallback: includes
      for (const term of terms) {
        const col = columns.find(c => c.toLowerCase().includes(term.toLowerCase()));
        if (col) return col;
      }
      return null;
    };

    const agendaColumn = findColumn(['Agenda item', 'agenda', 'ai']);
    const tdocColumn   = findColumn(['TDoc', 'tdoc', 'document', 'doc']);
    const sourceColumn = findColumn(['Source', 'source', 'company']);

    console.log('Columns found:', { agendaColumn, tdocColumn, sourceColumn });
    if (!agendaColumn || !tdocColumn || !sourceColumn) {
      return Response.json({
        success: false,
        error: `Missing required columns. Found: ${columns.join(', ')}`
      });
    }

    // --- Filter by agenda item ---
    const normalizeAgenda = (str) => String(str ?? '').trim().toLowerCase();
    const searchValue = normalizeAgenda(agendaItem);
    const filteredRows = data.filter(row => {
      const cellValue = normalizeAgenda(row[agendaColumn]);
      return (
        cellValue === searchValue ||
        cellValue.startsWith(searchValue + ' ') ||
        cellValue.startsWith(searchValue + '.')
      );
    });

    console.log('Filtered to', filteredRows.length, 'rows');
    if (filteredRows.length === 0) {
      return Response.json({
        success: false,
        error: `No documents found for agenda item "${agendaItem}".`
      });
    }

    // --- Build results ---
    const documents = filteredRows
      .map(row => {
        const tdoc = String(row[tdocColumn] ?? '').trim();
        const source = String(row[sourceColumn] ?? '').trim();
        return {
          tdoc,
          source,
          file_url: `${baseUrl}${tdoc}.zip`
        };
      })
      .filter(doc => !!doc.tdoc);

    // --- Update session ---
    await base44.asServiceRole.entities.DocumentSession.update(sessionId, {
      status: "completed",
      documents
    });

    return Response.json({
      success: true,
      documents,
      totalFound: documents.length
    });
  } catch (error) {
    console.error('=== CRITICAL ERROR ===');
    console.error('Error:', error.message);
    console.error('Stack:', error.stack);
    return Response.json({
      success: false,
      error: `Processing failed: ${error.message ?? 'Unknown error'}`,
      errorType: error.constructor?.name
    }, { status: 500 });
  }
});