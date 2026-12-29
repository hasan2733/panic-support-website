/**
 * "My toolbox" row on the Dashboard (issue #201): pin up to six favourite
 * tools, and unpin or reorder them in edit mode. Every control is a native
 * button, so edit mode works with the keyboard. Saved on this device only.
 */
import { useEffect, useState, type ComponentType } from 'react';
import {
  PINNABLE_TOOLS,
  SUGGESTED_TOOLS,
  TOOLBOX_MAX,
  moveTool,
  pinTool,
  readToolboxState,
  saveToolbox,
  subscribeToolbox,
  unpinTool,
  type ToolId,
} from '../lib/toolbox';
import { useLanguage } from '../i18n/LanguageContext';

export interface ToolboxTool {
  id: ToolId;
  title: string;
  Icon: ComponentType<{ className?: string }>;
  action: () => void;
}

const smallButton =
  'min-h-11 rounded-full border border-night-700 px-3 text-xs font-medium text-mist-300 hover:text-mist-50 disabled:cursor-not-allowed disabled:opacity-40';

export default function Toolbox({ tools }: { tools: ToolboxTool[] }) {
  const { t } = useLanguage();
  // Encrypted at rest (#512): while pins decrypt, `pending` keeps
  // editing disabled so an empty read cannot overwrite real pins;
  // the subscription re-renders when they land (or another tab /
  // scope changes them).
  const [toolboxState, setToolboxState] = useState(readToolboxState);
  const pinned = toolboxState.pinned;
  const pending = toolboxState.pending;
  const [editing, setEditing] = useState(false);
  useEffect(
    () => subscribeToolbox(() => setToolboxState(readToolboxState())),
    [],
  );

  const byId = new Map(tools.map((tool) => [tool.id, tool]));
  const available = PINNABLE_TOOLS.filter((id) => byId.has(id));
  const pinnedTools = pinned.flatMap((id) => byId.get(id) ?? []);
  const unpinned = available.filter((id) => !pinned.includes(id));
  const full = pinned.length >= TOOLBOX_MAX;

  const update = (next: ToolId[]) => {
    if (pending) return;
    setToolboxState({ pinned: next, pending: false });
    saveToolbox(next);
  };

  return (
    <div data-testid="toolbox">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-display text-base text-mist-50">{t('dash.toolbox')}</h3>
        <button
          type="button"
          disabled={pending}
          onClick={() => setEditing((e) => !e)}
          aria-pressed={editing}
          className={smallButton}
        >
          {editing ? t('dash.toolboxDone') : t('dash.toolboxEdit')}
        </button>
      </div>

      {pinnedTools.length === 0 && !editing && (
        <div className="rounded-2xl border border-dashed border-night-700 p-3">
          <p className="mb-2 text-xs text-mist-500">{t('dash.toolboxEmpty')}</p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTED_TOOLS.filter((id) => byId.has(id)).map((id) => (
              <button
                key={id}
                type="button"
                disabled={pending}
                onClick={() => update(pinTool(pinned, id))}
                className={smallButton}
              >
                {t('dash.toolboxPin')} {byId.get(id)?.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {pinnedTools.length > 0 && !editing && (
        <ul className="flex flex-wrap gap-2">
          {pinnedTools.map((tool) => (
            <li key={tool.id}>
              <button
                type="button"
                onClick={tool.action}
                className="flex min-h-11 items-center gap-2 rounded-2xl border border-glow-400/30 bg-glow-500/10 px-3 text-sm font-medium text-mist-100 hover:bg-glow-500/20"
              >
                <tool.Icon className="h-[18px] w-[18px] shrink-0 text-glow-300" />
                {tool.title}
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <div className="space-y-3">
          <ul className="space-y-2">
            {pinnedTools.map((tool, index) => (
              <li
                key={tool.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-night-700/70 bg-night-900/75 px-3 py-2"
              >
                <span className="flex items-center gap-2 text-sm text-mist-100">
                  <tool.Icon className="h-[18px] w-[18px] shrink-0 text-glow-300" />
                  {tool.title}
                </span>
                <span className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => update(moveTool(pinned, tool.id, -1))}
                    aria-label={`${t('dash.toolboxUp')}: ${tool.title}`}
                    className={smallButton}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === pinnedTools.length - 1}
                    onClick={() => update(moveTool(pinned, tool.id, 1))}
                    aria-label={`${t('dash.toolboxDown')}: ${tool.title}`}
                    className={smallButton}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => update(unpinTool(pinned, tool.id))}
                    aria-label={`${t('dash.toolboxUnpin')}: ${tool.title}`}
                    className={smallButton}
                  >
                    {t('dash.toolboxUnpin')}
                  </button>
                </span>
              </li>
            ))}
          </ul>

          {unpinned.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs text-mist-500">
                {full ? t('dash.toolboxFull') : t('dash.toolboxAdd')}
              </p>
              <div className="flex flex-wrap gap-2">
                {unpinned.map((id) => (
                  <button
                    key={id}
                    type="button"
                    disabled={full}
                    onClick={() => update(pinTool(pinned, id))}
                    className={smallButton}
                  >
                    {t('dash.toolboxPin')} {byId.get(id)?.title}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
