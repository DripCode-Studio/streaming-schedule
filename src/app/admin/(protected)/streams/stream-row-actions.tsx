'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

interface Props {
  streamId: string;
  recurrenceId?: string | null;
}

export function StreamRowActions({ streamId, recurrenceId }: Props) {
  const router = useRouter();
  const [deleting, setDeleting] = useState<'single' | 'series' | null>(null);

  async function handleDelete() {
    if (!confirm('Delete this stream? This cannot be undone.')) return;
    setDeleting('single');
    const res = await fetch(`/api/streams/${streamId}`, { method: 'DELETE' });
    setDeleting(null);
    if (res.ok) {
      router.refresh();
    } else {
      alert('Failed to delete stream.');
    }
  }

  async function handleDeleteSeries() {
    if (!confirm('Delete every stream in this recurring series? This cannot be undone.')) return;
    setDeleting('series');
    const res = await fetch(`/api/streams/${streamId}?scope=series`, { method: 'DELETE' });
    setDeleting(null);
    if (res.ok) {
      router.refresh();
    } else {
      alert('Failed to delete the recurring series.');
    }
  }

  return (
    <div className="flex flex-shrink-0 items-center gap-4 font-mono text-xs">
      <Link href={`/admin/streams/${streamId}`} className="text-muted hover:text-accent">
        Edit
      </Link>
      <Link href={`/admin/streams/new?duplicateFrom=${streamId}`} className="text-muted hover:text-accent">
        Duplicate
      </Link>
      {recurrenceId && (
        <button onClick={handleDeleteSeries} disabled={deleting !== null} className="text-muted hover:text-danger">
          {deleting === 'series' ? 'Deleting…' : 'Delete series'}
        </button>
      )}
      <button onClick={handleDelete} disabled={deleting !== null} className="text-muted hover:text-danger">
        {deleting === 'single' ? 'Deleting…' : 'Delete'}
      </button>
    </div>
  );
}
