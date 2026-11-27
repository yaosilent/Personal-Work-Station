import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** 只读 current，允许 RefObject<HTMLButtonElement> 传给更宽的元素类型。 */
type FocusTarget = { readonly current: HTMLElement | null }

interface ModalProps {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** 打开时优先聚焦的元素，例如危险确认里的「取消」。 */
  initialFocusRef?: FocusTarget
}

function getFocusable(container: HTMLElement): HTMLElement | null {
  const selector =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  return container.querySelector<HTMLElement>(selector)
}

/** 表单弹窗优先聚焦第一个输入控件，比聚焦右上角关闭按钮更符合预期。 */
function getInitialFocus(container: HTMLElement): HTMLElement | null {
  const field = container.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])',
  )
  return field ?? getFocusable(container)
}

/**
 * 基于原生 <dialog> 的弹层：showModal 自带焦点陷阱与 Esc 关闭。
 * 额外处理两件浏览器差异较大的事：
 * 1. 打开时若表单没有 autoFocus，主动聚焦第一个可操作元素；
 * 2. 关闭后把焦点还给触发按钮，避免键盘用户丢失位置。
 */
export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  initialFocusRef,
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const restoreRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (open && !element.open) {
      restoreRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      element.showModal()
      const preferred = initialFocusRef?.current ?? getInitialFocus(element)
      preferred?.focus()
    }
    if (!open) {
      if (element.open) element.close()
      // 原生 Esc 会先关闭 dialog，这里不能只依赖 element.open 判断。
      const restore = restoreRef.current
      restoreRef.current = null
      if (restore?.isConnected) restore.focus()
    }
  }, [open, initialFocusRef])

  // 表单弹窗用 key 重挂载来重置状态，关闭时组件会直接卸载；
  // 因此卸载清理里也要把焦点还给触发按钮。
  useEffect(
    () => () => {
      const restore = restoreRef.current
      restoreRef.current = null
      if (restore?.isConnected) restore.focus()
    },
    [],
  )

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose()
      }}
    >
      {open && (
        <>
          <div className="dialog-head">
            <div className="page-head-text">
              <h2 className="dialog-title">{title}</h2>
              {description && <p className="card-sub">{description}</p>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
              <X />
            </button>
          </div>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-foot">{footer}</div>}
        </>
      )}
    </dialog>
  )
}

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null)

  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      initialFocusRef={cancelRef}
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="soft">{description}</p>
    </Modal>
  )
}
