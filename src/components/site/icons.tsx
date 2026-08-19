/**
 * Ícones em traço do site público (24×24, stroke 1.5, herdam currentColor).
 * Desenhados à mão — dependências mínimas são regra do projeto (sem lib de ícones).
 * Todos decorativos por padrão (aria-hidden); o texto adjacente dá o significado.
 */

interface IconProps {
  size?: number;
  className?: string;
}

function IconBase({
  size = 20,
  className,
  children,
}: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {children}
    </svg>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />
    </IconBase>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
    </IconBase>
  );
}

/** Pôr do sol: meia-volta do sol pousada no horizonte, raios ainda acesos. */
export function SunsetIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7 15.5a5 5 0 0 1 10 0" />
      <path d="M2.5 15.5h19" />
      <path d="M12 5.5v2M5.9 8.4l1.4 1.4M18.1 8.4l-1.4 1.4" />
    </IconBase>
  );
}

/** Carrinho de supermercado: alça, cesto e as duas rodas. */
export function CartIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M2.5 4h2l2.6 11.5h9.9L19.4 8H5.4" />
      <circle cx="9.5" cy="19.5" r="1.5" />
      <circle cx="16.5" cy="19.5" r="1.5" />
    </IconBase>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8 5.5v13l11-6.5L8 5.5Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 9h16M4 15h16" />
    </IconBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </IconBase>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6 9 6 6 6-6" />
    </IconBase>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 12h16m-6-6 6 6-6 6" />
    </IconBase>
  );
}

export function InstagramIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <path d="M17.2 6.8h.01" />
    </IconBase>
  );
}

/** Glifo de reel: moldura com claquete no topo e play preenchido. */
export function ReelsIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <path d="M3.5 8.5h17M9 3.5l2.6 5M15 3.5l2.6 5" />
      <path d="M10.5 11.8v6l4.8-3-4.8-3Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}
