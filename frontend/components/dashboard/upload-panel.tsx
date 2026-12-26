"use client";

import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  Loader2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";

import {
  DOCUMENT_TYPE_OPTIONS,
  IngestionApiError,
  formatFileSize,
  uploadDocument,
  type DocumentType,
  type UploadDocumentResponse,
} from "@/lib/ingestion";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

type FeedbackState =
  | { kind: "success"; title: string; detail: string }
  | { kind: "error"; title: string; detail: string; status?: number };

interface UploadPanelProps {
  onUploaded: (result: UploadDocumentResponse) => Promise<void> | void;
}

export function UploadPanel({ onUploaded }: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [docType, setDocType] = useState<DocumentType>("transactions_csv");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [clientWarning, setClientWarning] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const activeRule =
    DOCUMENT_TYPE_OPTIONS.find((opt) => opt.value === docType) ??
    DOCUMENT_TYPE_OPTIONS[0];

  function validateFile(file: File, type: DocumentType): string | null {
    const rule =
      DOCUMENT_TYPE_OPTIONS.find((opt) => opt.value === type) ??
      DOCUMENT_TYPE_OPTIONS[0];
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(rule.extension)) {
      return `Invalid file extension for ${rule.label}. Please select a ${rule.extension} file.`;
    }
    if (file.size === 0) {
      return "The selected file is empty.";
    }
    if (file.size > MAX_FILE_BYTES) {
      return `File size (${formatFileSize(file.size)}) exceeds the 10 MB limit.`;
    }
    return null;
  }

  function pickFile(file: File | null) {
    setFeedback(null);
    if (!file) {
      setSelectedFile(null);
      setClientWarning(null);
      return;
    }
    setSelectedFile(file);
    setClientWarning(validateFile(file, docType));
  }

  function handleDocTypeChange(nextType: DocumentType) {
    setDocType(nextType);
    setFeedback(null);
    if (selectedFile) {
      setClientWarning(validateFile(selectedFile, nextType));
    } else {
      setClientWarning(null);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    pickFile(file);
    // Allow selecting the same file again after clearing or fixing it.
    event.target.value = "";
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    pickFile(file);
  }

  async function handleUpload() {
    if (!selectedFile) return;
    const warning = validateFile(selectedFile, docType);
    if (warning) {
      setClientWarning(warning);
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      const result = await uploadDocument(selectedFile, docType);
      const parsedCount =
        result.document.row_count ?? result.parsed_transactions_count;
      setFeedback({
        kind: "success",
        title:
          result.document.doc_type === "transactions_csv"
            ? `Uploaded and parsed ${parsedCount} transaction${parsedCount === 1 ? "" : "s"}`
            : "Document uploaded successfully",
        detail: `${result.document.original_filename} (${formatFileSize(
          result.document.file_size_bytes
        )}) stored securely in PostgreSQL.`,
      });
      setSelectedFile(null);
      setClientWarning(null);
      await onUploaded(result);
    } catch (err) {
      if (err instanceof IngestionApiError) {
        const title =
          err.status === 429
            ? "Rate limit reached (HTTP 429)"
            : err.status === 409
            ? "Duplicate file detected (HTTP 409)"
            : err.status === 422
            ? "CSV parsing failed (HTTP 422)"
            : err.status === 400
            ? "Invalid or spoofed file (HTTP 400)"
            : err.status === 413
            ? "File too large (HTTP 413)"
            : `Upload failed (HTTP ${err.status})`;
        setFeedback({
          kind: "error",
          title,
          detail: err.message,
          status: err.status,
        });
      } else {
        setFeedback({
          kind: "error",
          title: "Upload failed",
          detail: "Could not reach the API server. Please try again.",
        });
      }
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Upload Financial Document
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            CSV ledgers are validated with exact decimal math and parsed
            immediately. PDFs are deduplicated and stored safely for later phases.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 self-start">
          {DOCUMENT_TYPE_OPTIONS.map((option) => {
            const active = option.value === docType;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => handleDocTypeChange(option.value)}
                disabled={uploading}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-[#0b1220] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-6 transition ${
          isDragging
            ? "border-emerald-500 bg-emerald-50/60"
            : selectedFile && !clientWarning
            ? "border-emerald-300 bg-emerald-50/25"
            : clientWarning
            ? "border-amber-300 bg-amber-50/30"
            : "border-slate-200 bg-slate-50/60 hover:border-slate-300"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={activeRule.accept}
          onChange={handleInputChange}
          className="sr-only"
          aria-label="Choose document file"
        />

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                isDragging
                  ? "border-emerald-300 bg-emerald-100 text-emerald-700"
                  : "border-slate-200 bg-white text-emerald-600"
              }`}
            >
              {selectedFile ? (
                <FileUp className="h-5 w-5" />
              ) : (
                <UploadCloud className="h-5 w-5" />
              )}
            </span>

            <div className="min-w-0">
              {selectedFile ? (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {selectedFile.name}
                    </p>
                    <button
                      type="button"
                      onClick={() => pickFile(null)}
                      disabled={uploading}
                      aria-label="Clear selected file"
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {formatFileSize(selectedFile.size)} &middot; Expected{" "}
                    <span className="font-mono">{activeRule.extension}</span>{" "}
                    (max 10 MB)
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-slate-900">
                    Drag and drop your{" "}
                    <span className="text-emerald-700">{activeRule.label}</span>{" "}
                    here
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Accepts <span className="font-mono">{activeRule.extension}</span>{" "}
                    files up to 10 MB. Deduplicated per user via SHA-256.
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Browse file
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={!selectedFile || Boolean(clientWarning) || uploading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <UploadCloud className="h-4 w-4" />
                  <span>Upload</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {clientWarning && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{clientWarning}</span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`mt-3 flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-sm ${
            feedback.kind === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {feedback.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            )}
            <div className="min-w-0">
              <p className="font-medium">{feedback.title}</p>
              <p className="text-xs opacity-90 mt-0.5 break-words">
                {feedback.detail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </section>
  );
}
