// Extracts conclusion/summary section from HTML content
export function extractConclusion(htmlContent) {
  if (!htmlContent) return null;

  // Create a temporary DOM element to parse HTML
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlContent, 'text/html');
  
  // Find all headings
  const allElements = doc.body.querySelectorAll('h1, h2, h3, h4, h5, h6, p, strong, b');
  
  let conclusionStart = null;
  let conclusionContent = [];
  
  // Look for conclusion/summary heading
  const conclusionPatterns = /^(conclusion|conclusions|summary|summaries)$/i;
  
  for (let i = 0; i < allElements.length; i++) {
    const element = allElements[i];
    const text = element.textContent.trim();
    
    // Check if this is a conclusion heading
    if (conclusionPatterns.test(text)) {
      conclusionStart = i;
      break;
    }
  }
  
  if (conclusionStart === null) {
    return null;
  }
  
  // Extract content after conclusion heading until next major heading or end
  const startElement = allElements[conclusionStart];
  const startTagName = startElement.tagName;
  
  // Collect all content after the conclusion heading
  let currentElement = startElement.nextElementSibling;
  
  while (currentElement) {
    const tagName = currentElement.tagName;
    
    // Stop if we hit another heading of same or higher level
    if (/^H[1-6]$/.test(tagName)) {
      const currentLevel = parseInt(tagName[1]);
      const startLevel = parseInt(startTagName[1]);
      if (currentLevel <= startLevel) {
        break;
      }
    }
    
    // Collect text content
    const text = currentElement.textContent.trim();
    if (text) {
      conclusionContent.push(text);
    }
    
    currentElement = currentElement.nextElementSibling;
  }
  
  return conclusionContent.join('\n\n');
}

export function extractTitle(htmlContent) {
  if (!htmlContent) return null;
  
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlContent, 'text/html');
  
  // Look for first h1 or h2
  const heading = doc.querySelector('h1, h2');
  return heading ? heading.textContent.trim() : null;
}