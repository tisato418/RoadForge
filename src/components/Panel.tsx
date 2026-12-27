import { ReactNode } from 'react';

interface PanelProps {
  title: string;
  meta?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** Blender 風の折りたたみプロパティパネル（クリスタのツールプロパティ寄りの読みやすさ） */
export function PropPanel({ title, meta, defaultOpen = true, children }: PanelProps) {
  return (
    <details className="prop-panel" open={defaultOpen}>
      <summary className="prop-panel__head">
        <span className="prop-panel__title">{title}</span>
        {meta && <span className="prop-panel__meta">{meta}</span>}
      </summary>
      <div className="prop-panel__body">{children}</div>
    </details>
  );
}

interface WorkspacePanelProps {
  title: string;
  meta?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** 平面 / 3D ビューポート用のパネル枠 */
export function WorkspacePanel({ title, meta, children, footer, className = '' }: WorkspacePanelProps) {
  return (
    <div className={`workspace-panel ${className}`.trim()}>
      <div className="panel-header">
        <span className="panel-header__title">{title}</span>
        {meta && <span className="panel-header__meta">{meta}</span>}
      </div>
      <div className="panel-body">{children}</div>
      {footer}
    </div>
  );
}
