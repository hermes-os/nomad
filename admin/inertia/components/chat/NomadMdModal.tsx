import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { IconX } from '@tabler/icons-react'
import StyledButton from '~/components/StyledButton'
import MarkdownEditor from '~/components/MarkdownEditor'
import { useNotifications } from '~/context/NotificationContext'
import api from '~/lib/api'

interface NomadMdModalProps {
  aiAssistantName?: string
  onClose: () => void
}

// Seeded into the editor when no Nomad.md exists yet. Nothing is written to disk
// until the user saves, so this is purely a starting point they can replace.
const NOMAD_MD_TEMPLATE = `# Nomad.md

<!--
This file holds custom instructions for your AI assistant. Everything here is
sent to the assistant as a system prompt on every chat — use it to set persona,
tone, priorities, and standing rules.

It is also stored on disk at storage/Nomad.md, so you can edit it directly.
Replace this template with your own instructions, then click Save.
-->

## About me

- (e.g. I'm setting up an off-grid homestead in a cold climate.)

## How the assistant should respond

- Be concise and practical.
- Prioritize safety and proven methods.
`

export default function NomadMdModal({ aiAssistantName, onClose }: NomadMdModalProps) {
  const queryClient = useQueryClient()
  const { addNotification } = useNotifications()
  const { data, isLoading } = useQuery({
    queryKey: ['nomad-md'],
    queryFn: () => api.getNomadMd(),
  })

  // What the editor starts with: the file once it loads, or the template when it is empty. Set
  // once, during render, so a refetch does not move it away from the text the editor shows.
  const [seeded, setSeeded] = useState<string | null>(null)
  if (data && seeded === null) {
    setSeeded(data.content.trim().length > 0 ? data.content : NOMAD_MD_TEMPLATE)
  }
  // The editor's text once the user edits it. A ref, because only Save and Escape read it.
  const draft = useRef<string | null>(null)
  const hasEdits = () => draft.current !== null && draft.current !== seeded

  const saveMutation = useMutation({
    mutationFn: (value: string) => api.saveNomadMd(value),
    onSuccess: (result) => {
      if (!result?.success) {
        addNotification({ type: 'error', message: 'Failed to save Nomad.md.' })
        return
      }
      addNotification({ type: 'success', message: 'Nomad.md saved. It applies to new messages.' })
      queryClient.invalidateQueries({ queryKey: ['nomad-md'] })
      onClose()
    },
    onError: (error: any) => {
      addNotification({ type: 'error', message: error?.message || 'Failed to save Nomad.md.' })
    },
  })

  const assistantName = aiAssistantName?.trim() || 'your AI assistant'

  return (
    // A modal dialog: focus moves in and stays, and the chat behind it is inert. Escape closes it
    // only while there are no unsaved edits and no save runs, so a habitual Escape in the editor
    // does not throw the edits away; Cancel and the X button still discard them. The panel
    // covers the backdrop, so a stray click beside the card does not close it either.
    <Dialog
      open={true}
      onClose={() => {
        if (saveMutation.isPending || hasEdits()) return
        onClose()
      }}
      className="relative z-50"
    >
      <DialogPanel className="fixed inset-0 flex items-center justify-center p-4 bg-black/30 backdrop-blur-sm">
        <div className="bg-surface-primary rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col">
          <div className="flex items-center justify-between p-6 border-b border-border-subtle shrink-0">
            <div>
              <DialogTitle as="h2" className="text-2xl font-semibold text-text-primary">
                Nomad.md
              </DialogTitle>
              <p className="text-sm text-text-muted mt-1">
                Custom instructions passed to {assistantName} as a system prompt on every chat.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2.5 hover:bg-surface-secondary rounded-lg transition-[color,background-color] focus-visible:focus-ring"
            >
              <IconX className="h-6 w-6 text-text-muted" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-y-auto flex-1 p-6">
            {isLoading || seeded === null ? (
              <div className="py-16 text-center text-text-muted">Loading…</div>
            ) : (
              <div className="rounded-lg border border-border-subtle overflow-hidden h-[55vh]">
                <MarkdownEditor
                  initialValue={seeded}
                  onChange={(value) => {
                    draft.current = value
                  }}
                  ariaLabel="Nomad.md instructions"
                  className="h-full text-sm"
                />
              </div>
            )}
            <p className="text-xs text-text-muted mt-3">
              Tip: this file is also stored on disk at{' '}
              <code className="font-mono">storage/Nomad.md</code> and can be edited directly.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 p-6 border-t border-border-subtle shrink-0">
            <StyledButton variant="outline" onClick={onClose} disabled={saveMutation.isPending}>
              Cancel
            </StyledButton>
            <StyledButton
              variant="primary"
              icon="IconCircleCheck"
              onClick={() => {
                const value = draft.current ?? seeded
                if (value !== null) saveMutation.mutate(value)
              }}
              loading={saveMutation.isPending}
              disabled={seeded === null}
            >
              Save
            </StyledButton>
          </div>
        </div>
      </DialogPanel>
    </Dialog>
  )
}
