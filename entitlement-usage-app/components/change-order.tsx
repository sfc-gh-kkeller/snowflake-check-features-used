'use client';

import { ErrorState } from '@/components/bits';
import { useSelection } from '@/components/selection';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { copyText } from '@/lib/clipboard';
import { getJson } from '@/lib/client';
import { useMutation } from '@tanstack/react-query';
import { Check, Copy, Download, FileText, X } from 'lucide-react';
import { useState } from 'react';

/** Sticky tray showing what is selected, and the dialog with the generated (never executed) script. */
export function ChangeOrder({ windowDays }: { windowDays: number }) {
  const sel = useSelection();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const generate = useMutation({
    mutationFn: () =>
      getJson<{ script: string; statements: number }>('/api/script', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          window: windowDays,
          roleGrants: [...sel.roleGrants.values()],
          rolePrivileges: [...sel.rolePrivileges.values()],
          entitlementIds: [...sel.entitlements.keys()],
        }),
      }),
  });

  if (!sel.count && !open) return null;

  const download = (script: string) => {
    const blob = new Blob([script], { type: 'text/sql' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `revoke-review-${new Date().toISOString().slice(0, 10)}.sql`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      {sel.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-redline bg-foreground text-background animate-rise">
          <div className="mx-auto flex max-w-7xl items-center gap-x-3 sm:gap-x-6 px-4 py-3 sm:px-8">
            <div className="min-w-0 flex-1">
              <p className="font-display text-base leading-tight sm:text-lg">
                Change order · <span className="tabular">{sel.count}</span> item{sel.count === 1 ? '' : 's'}
              </p>
              <p className="hidden truncate text-xs text-background/70 sm:block">
                {sel.roleGrants.size} role grant(s) · {sel.rolePrivileges.size} role privilege(s) · {sel.entitlements.size}{' '}
                user entitlement(s)
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-background hover:bg-background/10 hover:text-background"
              onClick={sel.clear}
            >
              <X className="h-4 w-4" /> <span className="hidden sm:inline">Clear</span>
            </Button>
            <Button
              size="sm"
              className="bg-redline text-white hover:bg-redline/90"
              onClick={() => {
                setOpen(true);
                setCopied(false);
                generate.mutate();
              }}
            >
              <FileText className="h-4 w-4" /> Generate<span className="hidden sm:inline"> revoke script</span>
            </Button>
          </div>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-4xl grid-rows-[auto_1fr_auto] overflow-hidden bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-medium">Revoke script — for review</DialogTitle>
            <DialogDescription>
              Nothing has been run. Privileges still used by other role members are left commented out. Entitlements
              marked "candidate" are a heuristic: verify them before revoking.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-auto border-l-2 border-redline bg-background">
            {generate.isPending && <p className="p-4 font-mono text-sm text-muted-foreground">Drafting…</p>}
            {generate.error && (
              <div className="p-4">
                <ErrorState error={generate.error} />
              </div>
            )}
            {generate.data && (
              <pre className="whitespace-pre-wrap break-words p-4 font-mono text-[12.5px] leading-relaxed">{generate.data.script}</pre>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={!generate.data}
              onClick={async () => setCopied(generate.data ? await copyText(generate.data.script) : false)}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button disabled={!generate.data} onClick={() => generate.data && download(generate.data.script)}>
              <Download className="h-4 w-4" /> Download .sql
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
