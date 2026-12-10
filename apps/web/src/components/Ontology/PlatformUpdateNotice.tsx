import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpCircle } from 'lucide-react';
import gt from 'semver/functions/gt';
import parse from 'semver/functions/parse';
import { OGDialog, OGDialogTemplate, useToastContext } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { FloatingTip } from './FloatingTip';
import { GITHUB_URL } from './links';

const CHECK_INTERVAL = 6 * 60 * 60 * 1000;

async function fetchLatestRelease({ signal }: { signal?: AbortSignal }): Promise<string | null> {
  const response = await fetch('https://api.github.com/repos/QXZG-AIP/OntoRaison/releases/latest', {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) return null;
  const release = await response.json();
  const version = typeof release?.tag_name === 'string' ? parse(release.tag_name) : null;
  if (!version || release.draft !== false || release.prerelease !== false || version.prerelease.length) {
    return null;
  }
  return release.tag_name.trim();
}

type PlatformUpdateProps = { currentVersion: string; collapsed: boolean };

export default function PlatformUpdateNotice({ currentVersion, collapsed }: PlatformUpdateProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [manualPrompt, setManualPrompt] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const { data: version } = useQuery({
    queryKey: ['ontoraison', 'latest-public-release'],
    queryFn: fetchLatestRelease,
    staleTime: CHECK_INTERVAL,
    refetchInterval: CHECK_INTERVAL,
    retry: false,
  });
  const installed = parse(currentVersion);
  if (!version || !installed || !gt(version, installed)) return null;

  const label = localize('com_ui_platform_update', { version });
  const description = localize('com_ui_platform_update_copy', { current: currentVersion });
  const copyPrompt = async () => {
    const prompt = localize('com_ui_platform_update_prompt', { version, repo: GITHUB_URL });
    try {
      await navigator.clipboard.writeText(prompt);
      showToast({ status: 'success', message: localize('com_ui_platform_update_copied') });
    } catch {
      setManualPrompt(prompt);
    }
  };

  return (
    <>
      <FloatingTip label={label} description={description} side={collapsed ? 'right' : 'top'}>
        <button
          ref={button}
          type="button"
          aria-label={label}
          aria-description={description}
          onClick={copyPrompt}
          className="inline-flex min-h-7 min-w-7 items-center justify-center gap-1.5 rounded-md bg-surface-secondary px-1.5 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowUpCircle className="size-4 shrink-0" aria-hidden="true" />
          {!collapsed && <span>{label}</span>}
        </button>
      </FloatingTip>
      {manualPrompt && (
        <OGDialog open onOpenChange={(open) => !open && setManualPrompt('')}>
          <OGDialogTemplate
            title={label}
            description={localize('com_ui_platform_update_manual')}
            returnFocusTo={button.current}
            className="max-w-lg"
            main={
              <textarea
                readOnly
                rows={6}
                value={manualPrompt}
                aria-label={localize('com_ui_ontology_case_prompt_label')}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full resize-y rounded-md border border-border-light bg-surface-secondary p-3 text-sm text-text-primary"
              />
            }
            showCancelButton={false}
            selection={{ selectText: localize('com_ui_close'), selectHandler: () => setManualPrompt('') }}
          />
        </OGDialog>
      )}
    </>
  );
}
