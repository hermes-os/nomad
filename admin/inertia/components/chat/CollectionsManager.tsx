import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import StyledModal from '../StyledModal'
import StyledButton from '~/components/StyledButton'
import { useNotifications } from '~/context/NotificationContext'
import api from '~/lib/api'
import { KB_COLLECTIONS_KEY, useKnowledgeCollections } from './knowledge_collections'

interface CollectionsManagerProps {
  onClose: () => void
}

export default function CollectionsManager({ onClose }: CollectionsManagerProps) {
  const { addNotification } = useNotifications()
  const queryClient = useQueryClient()
  const [editingName, setEditingName] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const { collections, isLoading } = useKnowledgeCollections()

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: [KB_COLLECTIONS_KEY] })
    queryClient.invalidateQueries({ queryKey: ['storedFiles'] })
  }

  // A failed request resolves undefined after api.ts has shown its error toast, so neither
  // mutation reports success without data.
  const renameMutation = useMutation({
    mutationFn: ({ oldName, newName }: { oldName: string; newName: string }) =>
      api.renameCollection(oldName, newName),
    onSuccess: (data) => {
      if (!data) return
      addNotification({ type: 'success', message: data?.message || 'Collection renamed.' })
      setEditingName(null)
      invalidateAll()
    },
    onError: (error: any) => {
      addNotification({ type: 'error', message: error?.message || 'Failed to rename collection.' })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (name: string) => api.deleteCollection(name),
    onSuccess: (data) => {
      if (!data) return
      addNotification({ type: 'success', message: data?.message || 'Collection removed.' })
      setConfirmDelete(null)
      invalidateAll()
    },
    onError: (error: any) => {
      addNotification({ type: 'error', message: error?.message || 'Failed to remove collection.' })
    },
  })

  return (
    <StyledModal
      open={true}
      title="Manage Collections"
      onClose={onClose}
      cancelText="Close"
      onCancel={onClose}
    >
      <>
        <p className="text-sm text-text-secondary mb-4">
          Rename or remove collections. Removing a collection doesn't delete any files —
          they're simply moved back to Uncategorized so you can re-sort them.
        </p>

        {isLoading && <p className="text-sm text-text-muted">Loading…</p>}
        {!isLoading && collections.length === 0 && (
          <p className="text-sm text-text-muted">
            No collections yet. Assign a file to a collection from the Knowledge Base table to create one.
          </p>
        )}

        <ul className="divide-y divide-border-subtle">
          {collections.map((name) => (
            <li key={name} className="flex items-center justify-between gap-3 py-3">
              {editingName === name ? (
                <>
                  <input
                    autoFocus
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    aria-label={`New name for ${name}`}
                    className="flex-1 min-w-0 rounded border border-line-strong bg-surface-primary px-2 py-1 text-sm text-text-primary focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring"
                  />
                  <StyledButton
                    variant="primary"
                    icon="IconCheck"
                    loading={renameMutation.isPending}
                    disabled={!editValue.trim() || editValue.trim() === name}
                    onClick={() =>
                      renameMutation.mutate({ oldName: name, newName: editValue.trim() })
                    }
                  >
                    Save
                  </StyledButton>
                  <StyledButton variant="outline" onClick={() => setEditingName(null)}>
                    Cancel
                  </StyledButton>
                </>
              ) : confirmDelete === name ? (
                <>
                  <span className="flex-1 text-sm text-text-primary">
                    Remove "{name}"? Files move to Uncategorized.
                  </span>
                  <StyledButton
                    variant="danger"
                    icon="IconTrash"
                    loading={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(name)}
                  >
                    Confirm
                  </StyledButton>
                  <StyledButton variant="outline" onClick={() => setConfirmDelete(null)}>
                    Cancel
                  </StyledButton>
                </>
              ) : (
                <>
                  <span className="flex-1 text-sm text-text-primary">{name}</span>
                  <StyledButton
                    variant="secondary"
                    icon="IconPencil"
                    onClick={() => {
                      setEditingName(name)
                      setEditValue(name)
                    }}
                  >
                    Rename
                  </StyledButton>
                  <StyledButton
                    variant="danger"
                    icon="IconTrash"
                    onClick={() => setConfirmDelete(name)}
                  >
                    Remove
                  </StyledButton>
                </>
              )}
            </li>
          ))}
        </ul>
      </>
    </StyledModal>
  )
}
