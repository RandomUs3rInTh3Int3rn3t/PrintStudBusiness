import React, { memo } from 'react';
import {
  Upload,
  Sparkles,
  Shirt,
  Download,
  Check,
  ChevronLeft,
  ChevronRight,
  Printer,
} from 'lucide-react';

const STEPS = [
  { id: 1, label: 'Upload', icon: Upload },
  { id: 2, label: 'Backdrop', icon: Sparkles },
  { id: 3, label: 'Attire', icon: Shirt },
  { id: 4, label: 'Export', icon: Download },
];

function StepSidebar({
  activeStep,
  onStepChange,
  hasPhoto,
  hasCutout,
  hasAttire,
  onSendToPrintSheet,
  children,
}) {
  const isCompleted = (stepId) => {
    if (stepId === 1) return hasPhoto;
    if (stepId === 2) return hasCutout;
    if (stepId === 3) return hasAttire;
    return false;
  };

  return (
    <aside className="w-full lg:w-[368px] xl:w-[388px] shrink-0 bg-[#121215] border-r border-zinc-800/90 flex flex-col h-full overflow-hidden">
      {/* 4-Step Segmented Navigation */}
      <nav className="grid grid-cols-4 border-b border-zinc-800/90 bg-[#0e0e11] p-1.5 gap-1 shrink-0">
        {STEPS.map((step) => {
          const Icon = step.icon;
          const active = activeStep === step.id;
          const done = isCompleted(step.id);
          const disabled = step.id > 1 && !hasPhoto;

          return (
            <button
              key={step.id}
              type="button"
              disabled={disabled}
              onClick={() => onStepChange(step.id)}
              className={`flex flex-col items-center justify-center py-2 px-1 rounded-md text-[11px] font-medium border transition-colors relative ${active
                ? 'bg-[#222229] text-zinc-100 border-zinc-700/80 shadow-sm'
                : disabled
                  ? 'text-zinc-600 border-transparent cursor-not-allowed'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-[#18181c]'
                }`}
            >
              <div className="relative">
                <Icon className={`w-3.5 h-3.5 mb-1 ${active ? 'text-blue-400' : ''}`} />
                {done && !active && (
                  <span className="absolute -top-1 -right-2 w-3 h-3 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center">
                    <Check className="w-2 h-2 stroke-[3]" />
                  </span>
                )}
              </div>
              <span className="truncate max-w-full">
                {step.id}. {step.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Scrollable Step Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {children}
      </div>

      {/* Bottom Step Navigation Footer */}
      <div className="p-3 border-t border-zinc-800/90 bg-[#101013] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          disabled={activeStep === 1}
          onClick={() => onStepChange(Math.max(1, activeStep - 1))}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-[#18181c] border border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Back
        </button>

        {activeStep < 4 ? (
          <button
            type="button"
            disabled={!hasPhoto}
            onClick={() => onStepChange(Math.min(4, activeStep + 1))}
            className="flex-1 inline-flex items-center justify-center gap-1 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            Next: {STEPS[activeStep]?.label}
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        ) : onSendToPrintSheet ? (
          <button
            type="button"
            disabled={!hasPhoto}
            onClick={onSendToPrintSheet}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Send to Print Sheet</span>
          </button>
        ) : (
          <span className="text-xs text-zinc-500 font-medium px-2">
            Print-ready PNG
          </span>
        )}
      </div>
    </aside>
  );
}

export default memo(StepSidebar);
