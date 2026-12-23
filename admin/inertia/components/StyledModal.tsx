import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import StyledButton, { StyledButtonProps } from './StyledButton'
import React from 'react'
import classNames from '~/lib/classNames'

export type StyledModalSize = 'sm' | 'md' | 'lg' | 'xl'

export type StyledModalProps = {
  /** Escape and backdrop clicks. Defaults to onCancel, so every dialog with a Cancel button
   * also closes the usual way. Neither closes the dialog while confirm or cancel is loading. */
  onClose?: () => void
  title: string
  cancelText?: string
  cancelIcon?: StyledButtonProps['icon']
  cancelLoading?: boolean
  confirmText?: string
  confirmIcon?: StyledButtonProps['icon']
  confirmVariant?: StyledButtonProps['variant']
  confirmLoading?: boolean
  confirmDisabled?: boolean
  open: boolean
  onCancel?: () => void
  onConfirm?: () => void
  children: React.ReactNode
  icon?: React.ReactNode
  /** Panel width: sm 400px, md 560px (default), lg 800px, xl 1100px. */
  size?: StyledModalSize
  /** Same as size="xl"; kept for existing call sites. */
  large?: boolean
}

const SIZE_CLASSES: Record<StyledModalSize, string> = {
  sm: 'sm:max-w-[25rem]',
  md: 'sm:max-w-[35rem]',
  lg: 'sm:max-w-[50rem]',
  xl: 'sm:max-w-[68.75rem]',
}

const StyledModal: React.FC<StyledModalProps> = ({
  children,
  title,
  open,
  onClose,
  cancelText = 'Cancel',
  cancelIcon,
  cancelLoading = false,
  confirmText = 'Confirm',
  confirmIcon,
  confirmVariant = 'primary',
  confirmLoading = false,
  confirmDisabled = false,
  onCancel,
  onConfirm,
  icon,
  size,
  large = false,
}) => {
  const dismiss = onClose ?? onCancel
  const busy = confirmLoading || cancelLoading
  const panelSize = size ?? (large ? 'xl' : 'md')

  return (
    <Dialog
      open={open}
      onClose={() => {
        // Escape and backdrop clicks wait for a running confirm or cancel to finish.
        if (busy) return
        dismiss?.()
      }}
      onKeyDown={(event: React.KeyboardEvent) => {
        // Headless UI blurs the focused element before it calls onClose, so a busy dialog stops
        // Escape first: Headless UI skips a keydown whose default is already prevented.
        if (event.key === 'Escape' && busy) event.preventDefault()
      }}
      className="relative z-50"
    >
      <DialogBackdrop
        transition
        className="fixed inset-0 bg-black/50 transition-opacity data-[closed]:opacity-0 data-[enter]:duration-300 data-[leave]:duration-200 data-[enter]:ease-out data-[leave]:ease-in"
      />
      <div className="fixed inset-0 z-10 w-screen overflow-y-auto">
        <div className="flex min-h-full items-end justify-center p-4 sm:items-center sm:px-4 !w-screen">
          <DialogPanel
            transition
            className={classNames(
              // Never taller than the screen: the header and the buttons stay in view and only the
              // body scrolls.
              'relative flex max-h-[calc(100dvh-2rem)] w-full transform flex-col overflow-hidden rounded-xl border border-line bg-surface-3 px-4 pb-4 pt-5 text-left shadow-xl transition-all data-[closed]:translate-y-4 data-[closed]:opacity-0 data-[enter]:duration-300 data-[leave]:duration-200 data-[enter]:ease-out data-[leave]:ease-in sm:p-6 data-[closed]:sm:translate-y-0 data-[closed]:sm:scale-95',
              SIZE_CLASSES[panelSize]
            )}
          >
            <div className="flex shrink-0 items-center gap-3">
              {/* Header icons are 24px whatever size the caller drew them at. */}
              {icon && <div className="flex-shrink-0 [&>svg]:size-6">{icon}</div>}
              <DialogTitle as="h3" className="text-lg font-semibold text-ink">
                {title}
              </DialogTitle>
            </div>
            {/* The 4px padding, taken back by the negative margin, keeps focus rings inside the
                scroll box. */}
            <div className="-mx-1 mt-2 min-h-0 overflow-y-auto p-1">{children}</div>
            <div className="mt-4 flex shrink-0 flex-col-reverse gap-3 sm:mt-5 sm:flex-row sm:justify-end">
              {cancelText && onCancel && (
                <StyledButton
                  variant="secondary"
                  onClick={() => {
                    if (onCancel) onCancel()
                  }}
                  icon={cancelIcon}
                  loading={cancelLoading}
                >
                  {cancelText}
                </StyledButton>
              )}
              {confirmText && onConfirm && (
                <StyledButton
                  variant={confirmVariant}
                  onClick={() => {
                    if (onConfirm) onConfirm()
                  }}
                  icon={confirmIcon}
                  loading={confirmLoading}
                  disabled={confirmDisabled}
                >
                  {confirmText}
                </StyledButton>
              )}
            </div>
          </DialogPanel>
        </div>
      </div>
    </Dialog>
  )
}

export default StyledModal
