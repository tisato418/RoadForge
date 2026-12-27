import { useStore } from '../state/store';

/** かんたん / 詳細 UI 切り替え */
export function UiModeToggle() {
  const uiSimple = useStore((s) => s.uiSimple);

  return (
    <div className="ui-mode-toggle" role="group" aria-label="UIモード">
      <button
        type="button"
        className={`ui-mode-toggle__btn ${uiSimple ? 'is-active' : ''}`}
        onClick={() => useStore.getState().setUiSimple(true)}
      >
        かんたん
      </button>
      <button
        type="button"
        className={`ui-mode-toggle__btn ${!uiSimple ? 'is-active' : ''}`}
        onClick={() => useStore.getState().setUiSimple(false)}
      >
        詳細
      </button>
    </div>
  );
}
