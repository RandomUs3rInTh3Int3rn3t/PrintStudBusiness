import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  GEMINI_IMAGE_MODELS,
  GEMINI_QA_MODEL,
  resetGeminiBlockedCache,
  testGeminiApiKey,
} from '../utils/geminiClient';

export default function GeminiSettingsModal({
  isOpen,
  geminiConfig,
  onSave,
  onClear,
  onClose,
}) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [selectedModel, setSelectedModel] = useState(GEMINI_IMAGE_MODELS[0].id);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setApiKeyInput(geminiConfig?.apiKey || '');
    setSelectedModel(geminiConfig?.imageModel || GEMINI_IMAGE_MODELS[0].id);
    setShowKey(false);
    setTestResult(null);
  }, [isOpen, geminiConfig]);

  if (!isOpen) return null;

  const handleTest = async () => {
    resetGeminiBlockedCache();
    setTesting(true);
    setTestResult(null);
    try {
      await testGeminiApiKey(apiKeyInput);
      setTestResult({ ok: true, message: 'Connected! Gemini AI Studio key is valid.' });
    } catch (err) {
      setTestResult({ ok: false, message: err?.message || 'Key test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = (e) => {
    e.preventDefault();
    resetGeminiBlockedCache();
    onSave({
      apiKey: apiKeyInput.trim(),
      imageModel: selectedModel,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-[#16161b] border border-zinc-800 shadow-2xl p-5 space-y-4 text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Gemini AI Studio API</h2>
              <p className="text-[11px] text-zinc-400">
                Powers Masked Lasso Generative Fill &amp; Visual QA
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-zinc-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
                API Key
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-blue-400 hover:text-blue-300 underline"
              >
                Get key at aistudio.google.com
              </a>
            </div>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => {
                  setApiKeyInput(e.target.value);
                  setTestResult(null);
                }}
                placeholder="AIza..."
                className="w-full pl-3 pr-9 py-2 rounded-lg bg-[#111115] border border-zinc-700 text-zinc-100 placeholder:text-zinc-600 text-xs font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                title={showKey ? 'Hide key' : 'Show key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-300">
              Lasso Image Editing Model
            </div>
            <div className="space-y-1.5">
              {GEMINI_IMAGE_MODELS.map((model) => {
                const active = selectedModel === model.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => setSelectedModel(model.id)}
                    className={`w-full p-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? 'border-blue-500 bg-blue-500/10'
                        : 'border-zinc-800 bg-[#121216] hover:border-zinc-700'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-medium text-zinc-100">{model.label}</div>
                      <div className="text-[11px] text-zinc-400">{model.hint}</div>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                      {model.id}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-500 leading-snug">
              Free tier includes <span className="font-mono text-zinc-400">{GEMINI_QA_MODEL}</span>{' '}
              Smart Spot Planner &amp; Visual QA + local Content-Aware Heal. Pay-as-you-go billing on
              Google AI Studio unlocks cloud Nano Banana pixel generation.
            </p>
          </div>

          <p className="text-[11px] text-zinc-400 bg-zinc-900/80 border border-zinc-800 rounded-lg px-3 py-2 leading-snug">
            Key stays in this browser&apos;s <span className="font-mono">localStorage</span>. Requests
            send <span className="font-mono">store: false</span> so customer photos aren&apos;t stored on
            Google servers.
          </p>

          {testResult && (
            <div
              className={`rounded-lg px-3 py-2 text-xs border flex items-start gap-2 ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div>
              {geminiConfig?.apiKey && (
                <button
                  type="button"
                  onClick={() => {
                    resetGeminiBlockedCache();
                    onClear();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove Key</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={testing || !apiKeyInput.trim()}
                onClick={handleTest}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Test Key</span>
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
