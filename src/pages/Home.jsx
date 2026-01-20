import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FileText, Server, ListFilter, ArrowRight, Loader2 } from "lucide-react";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { base44 } from "@/api/base44Client";

export default function Home() {
  const [ftpUrl, setFtpUrl] = useState("");
  const [agendaItem, setAgendaItem] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    
    if (!ftpUrl.trim()) {
      setError("Please enter the FTP server URL");
      return;
    }
    if (!agendaItem.trim()) {
      setError("Please enter the Agenda Item");
      return;
    }

    setIsLoading(true);
    
    try {
      const session = await base44.entities.DocumentSession.create({
        ftp_url: ftpUrl.trim(),
        agenda_item: agendaItem.trim(),
        status: "pending"
      });
      
      navigate(createPageUrl(`Documents?sessionId=${session.id}`));
    } catch (err) {
      setError("Failed to create session. Please try again.");
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50">
      {/* Header */}
      <header className="px-6 py-8 md:px-12 lg:px-20">
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3"
        >
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1e3a5f] to-[#2d5a87] flex items-center justify-center">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <span className="text-2xl font-semibold text-[#1e3a5f] tracking-tight">QwikDoc</span>
        </motion.div>
      </header>

      {/* Main Content */}
      <main className="px-6 md:px-12 lg:px-20 pb-20">
        <div className="max-w-6xl mx-auto">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            {/* Left - Hero Text */}
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
            >
              <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-[#1e3a5f] leading-tight mb-6">
                Navigate 3GPP Documents
                <span className="block text-[#3b82f6]">Effortlessly</span>
              </h1>
              <p className="text-lg text-slate-600 leading-relaxed mb-8">
                Save hours of preparation time. QwikDoc helps standards engineers 
                quickly access, filter, and understand 3GPP meeting documents 
                before your next session.
              </p>
              
              <div className="flex flex-col sm:flex-row gap-4 text-sm text-slate-500">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center">
                    <Server className="w-4 h-4 text-blue-600" />
                  </div>
                  <span>Direct FTP Access</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center">
                    <ListFilter className="w-4 h-4 text-blue-600" />
                  </div>
                  <span>Smart Filtering</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center">
                    <FileText className="w-4 h-4 text-blue-600" />
                  </div>
                  <span>Instant Viewer</span>
                </div>
              </div>
            </motion.div>

            {/* Right - Form Card */}
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
            >
              <Card className="border-0 shadow-2xl shadow-slate-200/50 bg-white/80 backdrop-blur-sm">
                <CardHeader className="pb-4">
                  <CardTitle className="text-xl text-[#1e3a5f]">Get Started</CardTitle>
                  <CardDescription>
                    Enter the meeting details to access your documents
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSubmit} className="space-y-6">
                    <div className="space-y-2">
                      <Label htmlFor="ftp-url" className="text-sm font-medium text-slate-700">
                        FTP Server URL
                      </Label>
                      <div className="relative">
                        <Server className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <Input
                          id="ftp-url"
                          type="url"
                          placeholder="https://ftp.example.org/meeting/..."
                          value={ftpUrl}
                          onChange={(e) => setFtpUrl(e.target.value)}
                          className="pl-10 h-12 border-slate-200 focus:border-[#3b82f6] focus:ring-[#3b82f6]/20"
                        />
                      </div>
                      <p className="text-xs text-slate-500">
                        URL to the folder containing the Excel file and document archives
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="agenda-item" className="text-sm font-medium text-slate-700">
                        Agenda Item
                      </Label>
                      <div className="relative">
                        <ListFilter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <Input
                          id="agenda-item"
                          type="text"
                          placeholder="e.g., 7.1.2"
                          value={agendaItem}
                          onChange={(e) => setAgendaItem(e.target.value)}
                          className="pl-10 h-12 border-slate-200 focus:border-[#3b82f6] focus:ring-[#3b82f6]/20"
                        />
                      </div>
                      <p className="text-xs text-slate-500">
                        Filter documents by specific agenda item
                      </p>
                    </div>

                    {error && (
                      <motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="p-3 rounded-lg bg-red-50 border border-red-100"
                      >
                        <p className="text-sm text-red-600">{error}</p>
                      </motion.div>
                    )}

                    <Button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-12 bg-gradient-to-r from-[#1e3a5f] to-[#2d5a87] hover:from-[#162d4a] hover:to-[#1e3a5f] text-white font-medium transition-all duration-300"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Processing...
                        </>
                      ) : (
                        <>
                          Access Documents
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </>
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </motion.div>
          </div>
        </div>
      </main>
    </div>
  );
}