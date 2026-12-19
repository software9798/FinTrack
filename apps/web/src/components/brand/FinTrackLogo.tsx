import React from 'react';

export function FinTrackLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 via-purple-600 to-cyan-400 p-[1.5px] shadow-[0_0_18px_rgba(139,92,246,0.45)]">
        <div className="flex h-full w-full items-center justify-center rounded-[10.5px] bg-[#0D1029]">
          <svg
            viewBox="0 0 28 28"
            className="h-5 w-5"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ft-bars" x1="0" y1="26" x2="26" y2="2" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#8B5CF6" />
                <stop offset="55%" stopColor="#A855F7" />
                <stop offset="100%" stopColor="#38BDF8" />
              </linearGradient>
            </defs>
            <rect x="4" y="16" width="4" height="8" rx="1.5" fill="url(#ft-bars)" opacity="0.75" />
            <rect x="11" y="12" width="4" height="12" rx="1.5" fill="url(#ft-bars)" opacity="0.9" />
            <rect x="18" y="8" width="4" height="16" rx="1.5" fill="url(#ft-bars)" />
            <path
              d="M4.5 13L11.5 8L16.5 10.2L23.5 4M23.5 4H19.5M23.5 4V8"
              stroke="#E9D5FF"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
      {!compact && (
        <div className="flex flex-col leading-tight">
          <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            FinTrack
          </span>
          <span className="text-[11px] font-medium tracking-wide text-slate-500 dark:text-violet-200/70 whitespace-nowrap">
            Manage · Plan · Grow
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Custom vector illustration for the AI Personal Finance Assistant card,
 * matching the glowing violet/cyan futuristic companion in the reference design.
 */
export function AiAssistantBotArt({ className = 'h-32 w-32' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 180 180"
      className={className}
      fill="none"
      role="img"
      aria-label="FinTrack AI Finance Assistant"
    >
      <defs>
        <radialGradient id="bot-aura" cx="50%" cy="55%" r="50%">
          <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#0F1333" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bot-shell" x1="40" y1="30" x2="140" y2="155" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#A5B4FC" />
        </linearGradient>
        <linearGradient id="bot-visor" x1="55" y1="54" x2="125" y2="95" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0B112B" />
          <stop offset="100%" stopColor="#1E1B4B" />
        </linearGradient>
        <linearGradient id="bot-accent" x1="40" y1="90" x2="140" y2="150" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#22D3EE" />
        </linearGradient>
      </defs>

      {/* Ambient base glow & orbital ring */}
      <circle cx="90" cy="96" r="78" fill="url(#bot-aura)" />
      <ellipse
        cx="90"
        cy="154"
        rx="56"
        ry="11"
        stroke="url(#bot-accent)"
        strokeWidth="2.5"
        opacity="0.7"
      />
      <ellipse
        cx="90"
        cy="154"
        rx="36"
        ry="6"
        fill="#38BDF8"
        opacity="0.22"
      />

      {/* Antennae */}
      <line x1="70" y1="40" x2="64" y2="25" stroke="#C4B5FD" strokeWidth="3" strokeLinecap="round" />
      <circle cx="63" cy="23" r="4" fill="#38BDF8" />
      <line x1="110" y1="40" x2="116" y2="25" stroke="#C4B5FD" strokeWidth="3" strokeLinecap="round" />
      <circle cx="117" cy="23" r="4" fill="#A855F7" />

      {/* Left & Right Ear Pods */}
      <rect x="40" y="61" width="12" height="24" rx="6" fill="url(#bot-accent)" />
      <rect x="128" y="61" width="12" height="24" rx="6" fill="url(#bot-accent)" />

      {/* Head */}
      <rect x="49" y="38" width="82" height="64" rx="28" fill="url(#bot-shell)" />
      {/* Visor */}
      <rect x="59" y="51" width="62" height="38" rx="17" fill="url(#bot-visor)" stroke="#6366F1" strokeWidth="1.5" />
      {/* Glowing Cyan Eyes */}
      <circle cx="77" cy="69" r="7" fill="#22D3EE" />
      <circle cx="75" cy="67" r="2.2" fill="#FFFFFF" />
      <circle cx="103" cy="69" r="7" fill="#22D3EE" />
      <circle cx="101" cy="67" r="2.2" fill="#FFFFFF" />
      {/* Friendly Smile */}
      <path d="M84 80C86.5 83.2 93.5 83.2 96 80" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />

      {/* Neck */}
      <rect x="78" y="101" width="24" height="8" rx="4" fill="#4C1D95" />

      {/* Torso */}
      <path
        d="M60 112C60 107 64 105 70 105H110C116 105 120 107 120 112L115 142C114 147 110 150 104 150H76C70 150 66 147 65 142L60 112Z"
        fill="url(#bot-shell)"
      />
      {/* Chest Core */}
      <rect x="76" y="116" width="28" height="19" rx="7" fill="#1E1B4B" stroke="#7C3AED" strokeWidth="1.5" />
      <path d="M82 128L87 123L91 126L98 120" stroke="#22D3EE" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

      {/* Waving Right Arm & Steady Left Arm */}
      <path d="M58 116C46 122 42 132 45 140" stroke="url(#bot-shell)" strokeWidth="10" strokeLinecap="round" />
      <path d="M122 116C134 108 140 97 143 86" stroke="url(#bot-shell)" strokeWidth="10" strokeLinecap="round" />
      <circle cx="144" cy="83" r="6" fill="url(#bot-accent)" />
    </svg>
  );
}

export function UserAvatarBadge({
  initials,
  avatarUrl,
  className = 'h-9 w-9',
}: {
  initials: string;
  avatarUrl?: string | null;
  className?: string;
}) {
  const safeUrl =
    avatarUrl && /^(https?:\/\/|\/api\/v1\/)/i.test(avatarUrl.trim()) ? avatarUrl.trim() : null;
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-violet-500 via-indigo-600 to-cyan-500 text-xs font-bold text-white shadow-[0_0_12px_rgba(124,58,237,0.45)] ${className}`}
      aria-hidden="true"
    >
      {safeUrl ? (
        <img src={safeUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </div>
  );
}
