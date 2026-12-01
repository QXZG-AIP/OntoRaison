import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import MonacoEditor, { loader } from '@monaco-editor/react';
import { isDark, Spinner, ThemeContext } from '@librechat/client';
import * as monaco from 'monaco-editor';
import type { Monaco, OnMount } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';

/** Use the bundled monaco package — CDN loading often hangs in restricted networks. */
loader.config({ monaco });

interface OntologyEditorProps {
  path: string;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  readOnly?: boolean;
  focusPosition?: { line: number; column: number } | null;
}

export default function OntologyEditor({
  path,
  value,
  onChange,
  onSave,
  readOnly = false,
  focusPosition,
}: OntologyEditorProps) {
  const { theme } = useContext(ThemeContext);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const focusSource = useCallback((instance: editor.IStandaloneCodeEditor | null) => {
    if (!focusPosition || !instance) return;
    instance.setPosition({ lineNumber: focusPosition.line, column: focusPosition.column });
    instance.revealLineInCenter(focusPosition.line);
    instance.focus();
  }, [focusPosition]);

  useEffect(() => focusSource(editorRef.current), [focusSource]);

  const handleMount = useCallback<OnMount>(
    (editorInstance, monacoApi: Monaco) => {
      editorRef.current = editorInstance;
      editorInstance.addCommand(monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.KeyS, onSave);
      focusSource(editorInstance);
    },
    [focusSource, onSave],
  );

  const options = useMemo<editor.IStandaloneEditorConstructionOptions>(
    () => ({
      automaticLayout: true,
      bracketPairColorization: { enabled: true },
      folding: true,
      fontSize: 13,
      glyphMargin: false,
      lineHeight: 21,
      minimap: { enabled: false },
      overviewRulerBorder: false,
      overviewRulerLanes: 0,
      padding: { top: 12, bottom: 12 },
      renderLineHighlight: 'line',
      renderValidationDecorations: 'on',
      scrollBeyondLastLine: false,
      scrollbar: {
        verticalScrollbarSize: 8,
        horizontalScrollbarSize: 8,
        useShadows: false,
      },
      smoothScrolling: false,
      readOnly,
      tabSize: 2,
      wordWrap: 'on',
    }),
    [readOnly],
  );

  return (
    <div className="h-full min-h-0 w-full">
      <MonacoEditor
        height="100%"
        path={path}
        language="yaml"
        theme={isDark(theme) ? 'vs-dark' : 'light'}
        value={value}
        loading={
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-6 text-text-secondary" />
          </div>
        }
        onChange={(nextValue) => onChange(nextValue ?? '')}
        onMount={handleMount}
        options={options}
      />
    </div>
  );
}
