'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export interface AccountSettings {
  name: string;
  email: string;
  bio: string;
}

interface AccountSettingsFormProps {
  initialValues: AccountSettings;
  onSave: (values: AccountSettings) => Promise<void>;
}

function isEqual(a: AccountSettings, b: AccountSettings): boolean {
  return a.name === b.name && a.email === b.email && a.bio === b.bio;
}

export default function AccountSettingsForm({
  initialValues,
  onSave,
}: AccountSettingsFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<AccountSettings>(initialValues);
  const [savedValues, setSavedValues] = useState<AccountSettings>(initialValues);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const dirty = !isEqual(values, savedValues);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const valuesRef = useRef(values);
  valuesRef.current = values;

  // Warn on tab close / reload while there are unsaved changes.
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Warn on in-app route change (client-side navigation) while dirty.
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (!dirtyRef.current) return;
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor) return;

      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || anchor.target === '_blank') return;

      const nextUrl = new URL(href, window.location.href);
      if (nextUrl.origin !== window.location.origin) return;
      if (nextUrl.pathname === window.location.pathname) return;

      event.preventDefault();
      event.stopPropagation();
      setPendingHref(nextUrl.pathname + nextUrl.search + nextUrl.hash);
    };

    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, []);

  // Warn on browser back/forward navigation while dirty.
  useEffect(() => {
    if (!dirty) return;

    const handlePopState = () => {
      if (!dirtyRef.current) return;
      // Push the current entry back so the user stays on the form until they decide.
      window.history.pushState(null, '', window.location.href);
      setPendingHref(window.location.pathname + window.location.search + window.location.hash);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [dirty]);

  const handleChange = useCallback(
    (field: keyof AccountSettings) =>
      (
        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
      ) => {
        const { value } = event.target;
        setValues((prev) => ({ ...prev, [field]: value }));
      },
    []
  );

  const save = async (): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      await onSave(valuesRef.current);
      setSavedValues(valuesRef.current);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await save();
  };

  const handleSaveAndContinue = async () => {
    const saved = await save();
    if (!saved) return;
    const href = pendingHref;
    setPendingHref(null);
    if (href) router.push(href);
  };

  const handleDiscard = () => {
    const href = pendingHref;
    setPendingHref(null);
    setValues(savedValues);
    if (href) router.push(href);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="name" className="block text-sm font-medium">
          Name
        </label>
        <input
          id="name"
          type="text"
          value={values.name}
          onChange={handleChange('name')}
          className="mt-1 w-full rounded border px-3 py-2"
        />
      </div>

      <div>
        <label htmlFor="email" className="block text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={values.email}
          onChange={handleChange('email')}
          className="mt-1 w-full rounded border px-3 py-2"
        />
      </div>

      <div>
        <label htmlFor="bio" className="block text-sm font-medium">
          Bio
        </label>
        <textarea
          id="bio"
          value={values.bio}
          onChange={handleChange('bio')}
          rows={4}
          className="mt-1 w-full rounded border px-3 py-2"
        />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving || !dirty}
          className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        {dirty && (
          <span className="text-sm text-amber-600">Unsaved changes</span>
        )}
      </div>
    </form>
  );
}
