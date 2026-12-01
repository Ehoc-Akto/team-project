import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./ui";

export type CtxItem = {
  id: string;
  label?: string;
  icon?: IconName;
  swatch?: string;
  danger?: boolean;
  checked?: boolean;
  separator?: boolean;
  submenu?: CtxItem[];
};

function MenuList({
  items,
  openSub,
  setOpenSub,
  flip,
  onPick,
}: {
  items: CtxItem[];
  openSub: string | null;
  setOpenSub: (id: string | null) => void;
  flip: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <>
      {items.map(item =>
        item.separator ? (
          <div className="ctx-sep" key={item.id} role="separator" />
        ) : (
          <div className="ctx-row" key={item.id}>
            <button
              type="button"
              role="menuitem"
              className={`ctx-item ${item.danger ? "danger" : ""}`}
              aria-haspopup={item.submenu ? "menu" : undefined}
              aria-expanded={item.submenu ? openSub === item.id : undefined}
              onMouseEnter={() => setOpenSub(item.submenu ? item.id : null)}
              onClick={() => {
                if (item.submenu) setOpenSub(openSub === item.id ? null : item.id);
                else onPick(item.id);
              }}
            >
              {item.swatch ? (
                <span className="ctx-swatch" style={{ background: item.swatch }} />
              ) : item.icon ? (
                <Icon name={item.icon} size={15} />
              ) : (
                <span className="ctx-gap" />
              )}
              <span className="ctx-label">{item.label}</span>
              {item.checked && <Icon name="check" size={14} />}
              {item.submenu && <span className="ctx-arrow"><Icon name="chevron" size={12} /></span>}
            </button>
            {item.submenu && openSub === item.id && (
              <div className={`ctx-menu ctx-sub ${flip ? "left" : ""}`} role="menu">
                <MenuList
                  items={item.submenu}
                  openSub={null}
                  setOpenSub={() => undefined}
                  flip={flip}
                  onPick={onPick}
                />
              </div>
            )}
          </div>
        ),
      )}
    </>
  );
}

export default function ContextMenu({
  x,
  y,
  items,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  items: CtxItem[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [openSub, setOpenSub] = useState<string | null>(null);
  const flip = x > window.innerWidth - 460;

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    document.addEventListener("scroll", onClose, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      document.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  useEffect(() => {
    rootRef.current?.querySelector<HTMLButtonElement>(".ctx-item")?.focus();
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>(".ctx-item") ?? [])
      .filter(b => b.offsetParent !== null);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return (
    <div
      className="ctx-menu"
      role="menu"
      ref={rootRef}
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={onKeyDown}
      onContextMenu={e => e.preventDefault()}
    >
      <MenuList items={items} openSub={openSub} setOpenSub={setOpenSub} flip={flip} onPick={onPick} />
    </div>
  );
}