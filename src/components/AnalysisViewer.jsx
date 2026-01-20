import React, { useState } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FileText } from 'lucide-react';

export default function AnalysisViewer({ analysis, annotations = [] }) {
  const [processedContent, setProcessedContent] = useState(() => {
    let content = analysis;
    
    // Sort annotations by start_index in reverse to avoid index shifts
    const sortedAnnotations = [...annotations].sort((a, b) => 
      b.start_index - a.start_index
    );

    // Replace citation markers with clickable elements
    sortedAnnotations.forEach((annotation, idx) => {
      if (annotation.type === 'file_citation') {
        const citation = annotation.file_citation;
        const citationText = annotation.text; // e.g., "【4:13†source】"
        const quote = citation.quote || 'Source reference';
        
        // Create a unique identifier for this citation
        const citationId = `citation-${idx}`;
        
        // Replace the citation marker with a span element
        const replacement = `<span class="citation-marker" data-citation-id="${citationId}" data-quote="${encodeURIComponent(quote)}">[${idx + 1}]</span>`;
        
        content = content.substring(0, annotation.start_index) + 
                  replacement + 
                  content.substring(annotation.end_index);
      }
    });

    return content;
  });

  const handleCitationClick = (e) => {
    const citationMarker = e.target.closest('.citation-marker');
    if (citationMarker) {
      e.preventDefault();
      // Citation is already handled by tooltip on hover
    }
  };

  return (
    <TooltipProvider>
      <div 
        className="analysis-content"
        onClick={handleCitationClick}
        dangerouslySetInnerHTML={{ __html: processedContent }}
      />
      
      <style jsx>{`
        .analysis-content :global(.citation-marker) {
          display: inline-block;
          background: #3b82f6;
          color: white;
          font-size: 0.75rem;
          padding: 0.125rem 0.375rem;
          border-radius: 0.25rem;
          margin: 0 0.125rem;
          cursor: help;
          font-weight: 500;
          vertical-align: super;
          line-height: 1;
        }

        .analysis-content :global(.citation-marker:hover) {
          background: #2563eb;
        }

        .analysis-content :global(h1) {
          font-size: 1.5rem;
          font-weight: bold;
          color: #1e3a5f;
          margin-top: 1.5rem;
          margin-bottom: 1rem;
        }

        .analysis-content :global(h2) {
          font-size: 1.25rem;
          font-weight: 600;
          color: #1e3a5f;
          margin-top: 1.25rem;
          margin-bottom: 0.75rem;
        }

        .analysis-content :global(h3) {
          font-size: 1.125rem;
          font-weight: 600;
          color: #475569;
          margin-top: 1rem;
          margin-bottom: 0.5rem;
        }

        .analysis-content :global(ul), 
        .analysis-content :global(ol) {
          margin: 0.75rem 0;
          padding-left: 1.5rem;
        }

        .analysis-content :global(li) {
          margin: 0.25rem 0;
        }

        .analysis-content :global(table) {
          width: 100%;
          border-collapse: collapse;
          margin: 1rem 0;
          border: 1px solid #cbd5e1;
        }

        .analysis-content :global(th) {
          background: #f1f5f9;
          padding: 0.75rem 1rem;
          text-align: left;
          font-weight: 600;
          border: 1px solid #cbd5e1;
        }

        .analysis-content :global(td) {
          padding: 0.75rem 1rem;
          border: 1px solid #cbd5e1;
        }

        .analysis-content :global(p) {
          margin: 0.5rem 0;
          line-height: 1.6;
        }

        .analysis-content :global(strong) {
          font-weight: 600;
          color: #1e293b;
        }
      `}</style>

      {/* Render tooltips for each citation */}
      {annotations.map((annotation, idx) => {
        if (annotation.type === 'file_citation') {
          const quote = annotation.file_citation.quote || 'Source reference';
          return (
            <Tooltip key={idx}>
              <TooltipTrigger asChild>
                <span data-citation-id={`citation-${idx}`} />
              </TooltipTrigger>
              <TooltipContent className="max-w-md p-3 bg-slate-800 text-white">
                <div className="flex items-start gap-2">
                  <FileText className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-medium mb-1">Source Citation:</p>
                    <p className="text-sm">{quote}</p>
                  </div>
                </div>
              </TooltipContent>
            </Tooltip>
          );
        }
        return null;
      })}
    </TooltipProvider>
  );
}