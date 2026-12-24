// Kbd (components.md 1.16): desktop-only shortcut hint; hidden from assistive tech because the button label
// already names the action. `onAccent`: on a pink button it takes the button's own dark text colour.
export function Kbd({ children, onAccent = false }: { children: string; onAccent?: boolean }) {
  return (
    <kbd aria-hidden="true" className={`hidden rounded-xs border px-1 font-mono text-micro lg:inline ${onAccent ? 'border-current' : 'border-border-strong text-muted-foreground'}`}>
      {children}
    </kbd>
  );
}
