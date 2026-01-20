import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { 
  FileText, 
  ArrowLeft, 
  Search, 
  AlertCircle, 
  Loader2,
  Building2,
  ChevronRight,
  RefreshCw
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { base44 } from "@/api/base44Client";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { extractConclusion, extractTitle } from "../components/ConclusionExtractor";
import ReactMarkdown from "react-markdown";

export default function Documents() {
  const urlParams = new URLSearchParams(window.location.search);
  const sessionId = urlParams.get("sessionId");

  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [documentContent, setDocumentContent] = useState(null);
  const [loadingContent, setLoadingContent] = useState(false);
  const [contentError, setContentError] = useState("");
  const [extractionProgress, setExtractionProgress] = useState({ current: 0, total: 0 });
  const [skippedDocuments, setSkippedDocuments] = useState([]);
  const [selectedForAnalysis, setSelectedForAnalysis] = useState(new Set());
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState("");
  const [analysisAnnotations, setAnalysisAnnotations] = useState([]);
  const [analysisError, setAnalysisError] = useState("");

  useEffect(() => {
    if (sessionId) {
      loadSession();
    }
  }, [sessionId]);

  const loadSession = async () => {
    try {
      const sessions = await base44.entities.DocumentSession.filter({ id: sessionId });
      if (sessions.length > 0) {
        setSession(sessions[0]);
        
        if (sessions[0].status === "pending") {
          processDocuments(sessions[0]);
        } else if (sessions[0].status === "error") {
          setError(sessions[0].error_message || "An error occurred while processing documents");
          setLoading(false);
        } else {
          setLoading(false);
        }
      } else {
        setError("Session not found");
        setLoading(false);
      }
    } catch (err) {
      setError("Failed to load session");
      setLoading(false);
    }
  };

  const processDocuments = async (sessionData) => {
    setProcessing(true);
    try {
      const response = await base44.functions.invoke("processDocuments", {
        sessionId: sessionData.id,
        ftpUrl: sessionData.ftp_url,
        agendaItem: sessionData.agenda_item
      });

      if (response.data.success) {
        const updatedSession = {
          ...sessionData,
          status: "completed",
          documents: response.data.documents
        };
        setSession(updatedSession);
        
        // Auto-extract all documents in the background
        extractAllDocuments(updatedSession);
      } else {
        const errorMsg = response.data.error || "Failed to process documents";
        console.error("Processing error:", errorMsg);
        setError(errorMsg);
        setSession(prev => ({
          ...prev,
          status: "error",
          error_message: errorMsg
        }));
      }
    } catch (err) {
      const errorMsg = err.response?.data?.error || err.message || "Failed to process documents. Please check the URL and try again.";
      console.error("Processing exception:", err);
      setError(errorMsg);
    } finally {
      setLoading(false);
      setProcessing(false);
    }
  };

  const extractAllDocuments = async (sessionData) => {
    console.log("Auto-extracting all documents...");
    
    const totalDocs = sessionData.documents.length;
    let extractedCount = 0;
    
    // Count already extracted documents
    sessionData.documents.forEach(doc => {
      if (doc.extracted_content) extractedCount++;
    });
    
    setExtractionProgress({ current: extractedCount, total: totalDocs });
    
    for (const doc of sessionData.documents) {
      // Skip if already extracted
      if (doc.extracted_content) {
        console.log("Skipping already extracted:", doc.tdoc);
        continue;
      }

      try {
        console.log("Extracting:", doc.tdoc);
        const response = await base44.functions.invoke("extractDocument", {
          zipUrl: doc.file_url,
          tdoc: doc.tdoc
        });

        if (response.data.success) {
          extractedCount++;
          setExtractionProgress({ current: extractedCount, total: totalDocs });
          
          // Update local state only (don't persist to avoid document size limits)
          setSession(prev => ({
            ...prev,
            documents: prev.documents.map(d => 
              d.tdoc === doc.tdoc 
                ? { ...d, extracted_content: response.data.content, extracted_at: new Date().toISOString() }
                : d
            )
          }));
          
          console.log("Successfully extracted:", doc.tdoc);
        } else if (response.data.skipped) {
          // Document skipped due to old .doc format
          extractedCount++;
          setExtractionProgress({ current: extractedCount, total: totalDocs });
          setSkippedDocuments(prev => [...prev, { 
            tdoc: doc.tdoc, 
            source: doc.source,
            reason: response.data.error 
          }]);
          console.log("Skipped old format:", doc.tdoc);
        } else {
          console.error("Failed to extract:", doc.tdoc, response.data.error);
        }
      } catch (err) {
        console.error("Error extracting:", doc.tdoc, err.message);
      }
    }
    
    console.log("Finished auto-extraction");
  };

  const filteredDocs = session?.documents?.filter(doc => 
    doc.tdoc.toLowerCase().includes(searchTerm.toLowerCase()) ||
    doc.source.toLowerCase().includes(searchTerm.toLowerCase())
  ) || [];

  const handleDocumentSelect = async (doc) => {
    setSelectedDoc(doc);
    setDocumentContent(null);
    setContentError("");

    // Check if content is already cached
    if (doc.extracted_content) {
      console.log("Using cached content for:", doc.tdoc);
      setDocumentContent(doc.extracted_content);
      return;
    }

    setLoadingContent(true);

    try {
      console.log("Extracting document:", doc.tdoc, "from URL:", doc.file_url);
      
      const response = await base44.functions.invoke("extractDocument", {
        zipUrl: doc.file_url,
        tdoc: doc.tdoc
      });

      console.log("Extract response:", response.data);

      if (response.data.success) {
        setDocumentContent(response.data.content);
        
        // Update local state only (don't persist to avoid document size limits)
        setSession(prev => ({
          ...prev,
          documents: prev.documents.map(d => 
            d.tdoc === doc.tdoc 
              ? { ...d, extracted_content: response.data.content, extracted_at: new Date().toISOString() }
              : d
          )
        }));
        
        console.log("Content cached for:", doc.tdoc);
      } else {
        setContentError(response.data.error || "Failed to load document");
        console.error("Extract error:", response.data.error);
      }
    } catch (err) {
      console.error("Extract exception:", err);
      setContentError(`Failed to extract document: ${err.message || 'Unknown error'}`);
    } finally {
      setLoadingContent(false);
    }
  };

  const handleAnalyzeDocuments = async () => {
    setAnalyzing(true);
    setAnalysisError("");
    setAnalysisResult("");

    try {
      const docsToAnalyze = session.documents
        .filter(doc => selectedForAnalysis.has(doc.tdoc))
        .map(doc => ({
          tdoc: doc.tdoc,
          source: doc.source,
          file_url: doc.file_url
        }));

      if (docsToAnalyze.length === 0) {
        setAnalysisError("Please select at least one document to analyze");
        setAnalyzing(false);
        return;
      }

      console.log(`Analyzing ${docsToAnalyze.length} documents...`);

      const response = await base44.functions.invoke("analyzeDocuments", {
        documents: docsToAnalyze
      });

      if (response.data.success) {
        setAnalysisResult(response.data.analysis);
        setAnalysisAnnotations(response.data.annotations || []);
      } else {
        setAnalysisError(response.data.error || "Analysis failed");
      }
    } catch (err) {
      console.error("Analysis error:", err);
      setAnalysisError(`Failed to analyze documents: ${err.message}`);
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleDocumentSelection = (tdoc) => {
    setSelectedForAnalysis(prev => {
      const newSet = new Set(prev);
      if (newSet.has(tdoc)) {
        newSet.delete(tdoc);
      } else {
        newSet.add(tdoc);
      }
      return newSet;
    });
  };

  const selectAllDocuments = () => {
    const allDocs = session?.documents || [];
    setSelectedForAnalysis(new Set(allDocs.map(doc => doc.tdoc)));
  };

  const deselectAllDocuments = () => {
    setSelectedForAnalysis(new Set());
  };

  if (loading || processing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center"
        >
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#1e3a5f] to-[#2d5a87] flex items-center justify-center mx-auto mb-6">
            <Loader2 className="w-8 h-8 text-white animate-spin" />
          </div>
          <h2 className="text-xl font-semibold text-[#1e3a5f] mb-2">Processing Documents</h2>
          <p className="text-slate-500">Fetching and parsing Excel file...</p>
          <p className="text-sm text-slate-400 mt-4">This may take a moment</p>
        </motion.div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center"
        >
          <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-6">
            <AlertCircle className="w-8 h-8 text-red-500" />
          </div>
          <h2 className="text-xl font-semibold text-slate-800 mb-2">Unable to Process</h2>
          <p className="text-slate-600 mb-6">{error}</p>
          <Link to={createPageUrl("Home")}>
            <Button className="bg-[#1e3a5f] hover:bg-[#162d4a]">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Go Back & Try Again
            </Button>
          </Link>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to={createPageUrl("Home")}>
            <Button variant="ghost" size="icon" className="text-slate-600 hover:text-[#1e3a5f]">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-lg font-semibold text-[#1e3a5f]">QwikDoc</h1>
            <p className="text-sm text-slate-500">
              Agenda Item: <span className="font-medium text-slate-700">{session?.agenda_item}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-500">
            {filteredDocs.length} document{filteredDocs.length !== 1 ? 's' : ''} found
          </span>
        </div>
      </header>

      {/* Main Content with Tabs */}
      <Tabs defaultValue="preview" className="flex-1 flex flex-col overflow-hidden">
        <div className="border-b border-slate-200 bg-white px-6">
          <TabsList className="bg-transparent">
            <TabsTrigger value="preview" className="data-[state=active]:bg-slate-100">
              Document Preview
            </TabsTrigger>
            <TabsTrigger value="proposals" className="data-[state=active]:bg-slate-100">
              Proposals Compilation
            </TabsTrigger>
            <TabsTrigger value="summary" className="data-[state=active]:bg-slate-100">
              Document Summary
            </TabsTrigger>
            {skippedDocuments.length > 0 && (
              <TabsTrigger value="skipped" className="data-[state=active]:bg-slate-100">
                Placeholder Documents ({skippedDocuments.length})
              </TabsTrigger>
            )}
          </TabsList>
        </div>

        <TabsContent value="preview" className="flex-1 flex overflow-hidden mt-0">
          <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar - Document List */}
        <aside className="w-80 lg:w-96 bg-white border-r border-slate-200 flex flex-col">
          {/* Search */}
          <div className="p-4 border-b border-slate-100">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                placeholder="Search documents..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 bg-slate-50 border-slate-200"
              />
            </div>
          </div>

          {/* Document List */}
          <ScrollArea className="flex-1">
            <div className="p-2">
              <AnimatePresence>
                {filteredDocs.map((doc, index) => (
                  <motion.button
                    key={doc.tdoc}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.03 }}
                    onClick={() => handleDocumentSelect(doc)}
                    className={`w-full text-left p-4 rounded-xl mb-2 transition-all duration-200 group ${
                      selectedDoc?.tdoc === doc.tdoc
                        ? "bg-gradient-to-r from-[#1e3a5f] to-[#2d5a87] text-white shadow-lg"
                        : "bg-slate-50 hover:bg-slate-100 text-slate-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <FileText className={`w-4 h-4 flex-shrink-0 ${
                            selectedDoc?.tdoc === doc.tdoc ? "text-white/80" : "text-[#3b82f6]"
                          }`} />
                          <span className="font-semibold text-sm truncate">
                            {doc.tdoc}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 ml-6">
                          <Building2 className={`w-3 h-3 flex-shrink-0 ${
                            selectedDoc?.tdoc === doc.tdoc ? "text-white/60" : "text-slate-400"
                          }`} />
                          <span className={`text-xs truncate ${
                            selectedDoc?.tdoc === doc.tdoc ? "text-white/80" : "text-slate-500"
                          }`}>
                            {doc.source}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className={`w-4 h-4 flex-shrink-0 transition-transform ${
                        selectedDoc?.tdoc === doc.tdoc 
                          ? "text-white/60 translate-x-1" 
                          : "text-slate-300 group-hover:translate-x-1"
                      }`} />
                    </div>
                  </motion.button>
                ))}
              </AnimatePresence>

              {filteredDocs.length === 0 && (
                <div className="text-center py-12">
                  <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <p className="text-slate-500">No documents found</p>
                </div>
              )}
            </div>
          </ScrollArea>
        </aside>

        {/* Right - Document Viewer */}
        <main className="flex-1 flex flex-col bg-white">
          {selectedDoc ? (
            <motion.div
              key={selectedDoc.tdoc}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex-1 flex flex-col"
            >
              {/* Document Header */}
              <div className="px-8 py-6 border-b border-slate-100">
                <h2 className="text-xl font-semibold text-[#1e3a5f] mb-1">
                  {selectedDoc.tdoc}
                </h2>
                <p className="text-slate-500 flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  {selectedDoc.source}
                </p>
              </div>

              {/* Document Content */}
              <div className="flex-1 p-8 overflow-auto bg-slate-50">
                {loadingContent ? (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center">
                      <Loader2 className="w-12 h-12 text-[#1e3a5f] mx-auto mb-4 animate-spin" />
                      <p className="text-slate-600 mb-1">Extracting document...</p>
                      <p className="text-sm text-slate-400">This may take a moment</p>
                    </div>
                  </div>
                ) : contentError ? (
                  <div className="flex items-center justify-center h-full">
                    <div className="bg-white rounded-xl p-8 shadow-sm border border-red-100 max-w-md">
                      <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                        <AlertCircle className="w-6 h-6 text-red-500" />
                      </div>
                      <p className="text-center text-slate-700 mb-2 font-medium">Unable to Load Document</p>
                      <p className="text-center text-sm text-slate-500">{contentError}</p>
                    </div>
                  </div>
                ) : documentContent ? (
                  <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-sm p-12 min-h-full">
                    <div 
                      className="prose prose-slate max-w-none"
                      dangerouslySetInnerHTML={{ __html: documentContent }}
                    />
                  </div>
                ) : (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center">
                      <FileText className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                      <p className="text-slate-500 mb-2">No content loaded</p>
                      <p className="text-sm text-slate-400">
                        Select a document to view its contents
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <div className="w-20 h-20 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-6">
                  <FileText className="w-10 h-10 text-slate-300" />
                </div>
                <h3 className="text-lg font-medium text-slate-600 mb-2">
                  Select a Document
                </h3>
                <p className="text-slate-400">
                  Choose a document from the list to view its contents
                </p>
              </div>
            </div>
          )}
        </main>
          </div>
        </TabsContent>

        <TabsContent value="proposals" className="flex-1 overflow-auto mt-0 bg-slate-50">
          <div className="max-w-5xl mx-auto p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-[#1e3a5f] mb-2">Proposals Compilation</h2>
              <p className="text-slate-600">Conclusion sections from all documents</p>
            </div>

            {extractionProgress.total > 0 && extractionProgress.current < extractionProgress.total && (
              <div className="mb-6 bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 text-[#1e3a5f] animate-spin" />
                    <span className="font-medium text-slate-700">
                      Extracting documents: {extractionProgress.current} / {extractionProgress.total}
                    </span>
                  </div>
                  <span className="text-sm text-slate-500">
                    {Math.round((extractionProgress.current / extractionProgress.total) * 100)}%
                  </span>
                </div>
                <Progress 
                  value={(extractionProgress.current / extractionProgress.total) * 100} 
                  className="h-2"
                />
              </div>
            )}

            {session?.documents?.length > 0 ? (
              <div className="space-y-6">
                {session.documents.map((doc, index) => {
                  const conclusion = doc.extracted_content ? extractConclusion(doc.extracted_content) : null;
                  const title = doc.extracted_content ? extractTitle(doc.extracted_content) : null;

                  return (
                    <motion.div
                      key={doc.tdoc}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      className="bg-white rounded-xl shadow-sm border border-slate-200 p-6"
                    >
                      <div className="mb-4">
                        <h3 className="text-lg font-semibold text-[#1e3a5f] mb-1">{doc.tdoc}</h3>
                        <div className="flex items-center gap-2 text-sm text-slate-500 mb-1">
                          <Building2 className="w-4 h-4" />
                          <span>{doc.source}</span>
                        </div>
                        {title && (
                          <p className="text-sm text-slate-700 font-medium">{title}</p>
                        )}
                      </div>

                      {doc.extracted_content ? (
                        conclusion ? (
                          <div className="prose prose-sm prose-slate max-w-none">
                            <div className="bg-slate-50 rounded-lg p-4 border border-slate-200">
                              <p className="text-sm font-medium text-slate-700 mb-2">Conclusion:</p>
                              <div className="text-slate-600 whitespace-pre-wrap">{conclusion}</div>
                            </div>
                          </div>
                        ) : (
                          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm text-amber-700">
                            No conclusion section found in this document
                          </div>
                        )
                      ) : (
                        <div className="flex items-center gap-2 text-sm text-slate-500">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Document not extracted yet. Click on it in Document Preview to load.
                        </div>
                      )}

                      {index < session.documents.length - 1 && (
                        <div className="mt-6 pt-6 border-t border-slate-200" />
                      )}
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-12">
                <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <p className="text-slate-500">No documents available</p>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="summary" className="flex-1 flex overflow-hidden mt-0">
          <div className="flex-1 flex overflow-hidden">
            {/* Left Sidebar - Document Selection */}
            <aside className="w-80 lg:w-96 bg-white border-r border-slate-200 flex flex-col">
              {/* Header */}
              <div className="p-4 border-b border-slate-100">
                <h3 className="font-semibold text-[#1e3a5f] mb-2">Select Documents</h3>
                <div className="flex gap-2">
                  <Button 
                    size="sm" 
                    variant="outline" 
                    onClick={selectAllDocuments}
                    className="text-xs"
                  >
                    Select All
                  </Button>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    onClick={deselectAllDocuments}
                    className="text-xs"
                  >
                    Deselect All
                  </Button>
                </div>
              </div>

              {/* Document List */}
              <ScrollArea className="flex-1">
                <div className="p-2">
                  {session?.documents?.map((doc) => {
                    const isSelected = selectedForAnalysis.has(doc.tdoc);

                    return (
                      <div
                        key={doc.tdoc}
                        className={`p-3 rounded-lg mb-2 border transition-all ${
                          isSelected
                            ? "bg-[#1e3a5f]/5 border-[#1e3a5f]"
                            : "bg-slate-50 border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleDocumentSelection(doc.tdoc)}
                            className="mt-1"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <FileText className="w-3 h-3 text-[#3b82f6] flex-shrink-0" />
                              <span className="font-medium text-sm truncate">{doc.tdoc}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Building2 className="w-3 h-3 text-slate-400 flex-shrink-0" />
                              <span className="text-xs text-slate-500 truncate">{doc.source}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>

              {/* Analyze Button */}
              <div className="p-4 border-t border-slate-200">
                <Button
                  onClick={handleAnalyzeDocuments}
                  disabled={analyzing || selectedForAnalysis.size === 0}
                  className="w-full bg-[#1e3a5f] hover:bg-[#162d4a]"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Analyzing...
                    </>
                  ) : (
                    <>Analyze {selectedForAnalysis.size} Document{selectedForAnalysis.size !== 1 ? 's' : ''}</>
                  )}
                </Button>
              </div>
            </aside>

            {/* Right - Analysis Result */}
            <main className="flex-1 flex flex-col bg-slate-50 overflow-hidden">
              {analysisResult ? (
                <ScrollArea className="flex-1">
                  <div className="max-w-4xl mx-auto p-8">
                    <div className="bg-white rounded-xl shadow-sm p-8">
                      <h2 className="text-2xl font-bold text-[#1e3a5f] mb-6">Analysis Results</h2>
                      <ReactMarkdown 
                        className="prose prose-slate max-w-none"
                        components={{
                          h1: ({ children }) => <h1 className="text-2xl font-bold text-[#1e3a5f] mt-6 mb-4 pb-2 border-b-2 border-slate-200">{children}</h1>,
                          h2: ({ children }) => <h2 className="text-xl font-semibold text-[#1e3a5f] mt-5 mb-3">{children}</h2>,
                          h3: ({ children }) => <h3 className="text-lg font-semibold text-slate-700 mt-4 mb-2">{children}</h3>,
                          p: ({ children }) => {
                            // Clean up citation markers in paragraphs
                            const cleanChildren = React.Children.map(children, child => {
                              if (typeof child === 'string') {
                                return child.replace(/【\d+:\d+†([^】]+)】/g, (match, filename) => {
                                  const tdocMatch = filename.match(/(R\d+-\d+)/);
                                  return tdocMatch ? `[${tdocMatch[1]}]` : `[${filename}]`;
                                });
                              }
                              return child;
                            });
                            return <p className="text-slate-700 leading-relaxed mb-3">{cleanChildren}</p>;
                          },
                          ul: ({ children }) => <ul className="list-disc ml-6 mb-4 space-y-2">{children}</ul>,
                          ol: ({ children }) => <ol className="list-decimal ml-6 mb-4 space-y-2">{children}</ol>,
                          li: ({ children }) => {
                            // Clean up citation markers in list items
                            const cleanChildren = React.Children.map(children, child => {
                              if (typeof child === 'string') {
                                return child.replace(/【\d+:\d+†([^】]+)】/g, (match, filename) => {
                                  const tdocMatch = filename.match(/(R\d+-\d+)/);
                                  return tdocMatch ? `[${tdocMatch[1]}]` : `[${filename}]`;
                                });
                              }
                              return child;
                            });
                            return <li className="text-slate-700">{cleanChildren}</li>;
                          },
                          strong: ({ children }) => <strong className="font-semibold text-slate-900">{children}</strong>,
                          em: ({ children }) => <em className="italic text-slate-700">{children}</em>,
                          blockquote: ({ children }) => <blockquote className="border-l-4 border-[#1e3a5f] pl-4 py-2 my-4 bg-slate-50 text-slate-700 italic">{children}</blockquote>,
                          code: ({ inline, children }) => 
                            inline ? (
                              <code className="bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded text-sm font-mono">{children}</code>
                            ) : (
                              <code className="block bg-slate-900 text-slate-100 p-4 rounded-lg my-4 overflow-x-auto font-mono text-sm">{children}</code>
                            ),
                          table: ({ children }) => (
                            <div className="overflow-x-auto my-6 shadow-sm rounded-lg border border-slate-200">
                              <table className="min-w-full border-collapse">{children}</table>
                            </div>
                          ),
                          thead: ({ children }) => <thead className="bg-slate-100">{children}</thead>,
                          tbody: ({ children }) => <tbody className="bg-white">{children}</tbody>,
                          tr: ({ children }) => <tr className="border-b border-slate-200 last:border-0">{children}</tr>,
                          th: ({ children }) => {
                            // Clean up citation markers in table headers
                            const cleanChildren = React.Children.map(children, child => {
                              if (typeof child === 'string') {
                                return child.replace(/【\d+:\d+†([^】]+)】/g, (match, filename) => {
                                  const tdocMatch = filename.match(/(R\d+-\d+)/);
                                  return tdocMatch ? `[${tdocMatch[1]}]` : `[${filename}]`;
                                });
                              }
                              return child;
                            });
                            return <th className="px-4 py-3 text-left font-semibold text-slate-900 border-r border-slate-200 last:border-0">{cleanChildren}</th>;
                          },
                          td: ({ children }) => {
                            // Clean up citation markers in table cells
                            const cleanChildren = React.Children.map(children, child => {
                              if (typeof child === 'string') {
                                return child.replace(/【\d+:\d+†([^】]+)】/g, (match, filename) => {
                                  const tdocMatch = filename.match(/(R\d+-\d+)/);
                                  return tdocMatch ? `[${tdocMatch[1]}]` : `[${filename}]`;
                                });
                              }
                              return child;
                            });
                            return <td className="px-4 py-3 text-slate-700 border-r border-slate-200 last:border-0">{cleanChildren}</td>;
                          },
                          hr: () => <hr className="my-6 border-slate-300" />,
                        }}
                      >
                        {analysisResult}
                      </ReactMarkdown>
                    </div>
                  </div>
                </ScrollArea>
              ) : analysisError ? (
                <div className="flex-1 flex items-center justify-center">
                  <div className="bg-white rounded-xl p-8 shadow-sm border border-red-100 max-w-md">
                    <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="w-6 h-6 text-red-500" />
                    </div>
                    <p className="text-center text-slate-700 mb-2 font-medium">Analysis Failed</p>
                    <p className="text-center text-sm text-slate-500">{analysisError}</p>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center max-w-md px-6">
                    <div className="w-20 h-20 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-6">
                      <FileText className="w-10 h-10 text-slate-300" />
                    </div>
                    <h3 className="text-lg font-medium text-slate-600 mb-2">
                      Select Documents to Analyze
                    </h3>
                    <p className="text-slate-400">
                      Choose one or more documents from the list and click "Analyze Documents" to see commonalities and differences
                    </p>
                  </div>
                </div>
              )}
            </main>
          </div>
        </TabsContent>

        <TabsContent value="skipped" className="flex-1 overflow-auto mt-0 bg-slate-50">
          <div className="max-w-5xl mx-auto p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-[#1e3a5f] mb-2">Placeholder Documents</h2>
              <p className="text-slate-600">Documents that could not be processed due to format limitations</p>
            </div>

            <div className="space-y-4">
              {skippedDocuments.map((doc, index) => (
                <motion.div
                  key={doc.tdoc}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="bg-white rounded-xl shadow-sm border border-amber-200 p-6"
                >
                  <div className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0">
                      <AlertCircle className="w-5 h-5 text-amber-600" />
                    </div>
                    <div className="flex-1">
                      <h3 className="text-lg font-semibold text-[#1e3a5f] mb-1">{doc.tdoc}</h3>
                      <div className="flex items-center gap-2 text-sm text-slate-500 mb-2">
                        <Building2 className="w-4 h-4" />
                        <span>{doc.source}</span>
                      </div>
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-700">
                        {doc.reason}
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </TabsContent>
        </Tabs>
        </div>
        );
        }