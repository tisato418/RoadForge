import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import {
  exportGLB,
  exportOBJZip,
  exportProjectJSON,
  openProjectJSON,
} from '../export/exporters';

/** かんたんモード：ファイル操作を1メニューに集約 */
export function SimpleMenu() {
  const project = useStore((s) => s.project);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="simple-menu" ref={ref}>
      <button type="button" className="simple-menu__trigger" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        メニュー
      </button>
      {open && (
        <div className="simple-menu__drop">
          <button
            type="button"
            onClick={() => run(() => {
              if (confirm('新規プロジェクトを作成しますか？')) useStore.getState().newProject();
            })}
          >
            新規
          </button>
          <button
            type="button"
            onClick={() => run(() => {
              openProjectJSON().then((p) => useStore.getState().loadProject(p)).catch(() => {});
            })}
          >
            開く
          </button>
          <button type="button" onClick={() => run(() => exportProjectJSON(project))}>保存</button>
          <hr />
          <button type="button" className="btn-primary" onClick={() => run(() => exportGLB(project))}>glTF</button>
          <button type="button" onClick={() => run(() => exportOBJZip(project))}>OBJ</button>
          <hr />
          <button type="button" onClick={() => run(() => useStore.getState().setUiSimple(false))}>
            詳細モードへ
          </button>
        </div>
      )}
    </div>
  );
}
