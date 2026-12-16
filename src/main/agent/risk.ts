import type { RiskCategory } from '../../shared/types';

export interface RiskAssessment {
  risky: boolean;
  category?: RiskCategory;
  reason?: string;
}

export interface SafetyToggles {
  confirmDelete: boolean;
  confirmSend: boolean;
  confirmPayment: boolean;
  confirmShell: boolean;
  confirmModelRequest: boolean;
}

const PAYMENT_PATTERN =
  /\b(pay|payment|paying|purchase|buy|checkout|place (?:an |the )?order|transfer|send money|wire|donate|subscribe|billing|credit card|bank)\b/i;
const SHELL_PATTERN =
  /\b(shell|terminal|command[- ]line|powershell|cmd\.exe|bash|zsh|sudo|chmod|chown|rm\s+-rf|run (?:the |this |a )?(?:command|script|terminal)|execute (?:the |this |a )?(?:command|script|file)|npm run|pip install|reg (?:add|delete))\b/i;
const DELETE_PATTERN =
  /\b(delete|remove|erase|wipe|trash|uninstall|format|rm\s+-rf|empty trash|move to (?:the )?trash|clear (?:all|history|data))\b/i;
const SEND_PATTERN =
  /\b(send|email|e-mail|message|post|tweet|publish|reply|submit|share|invite|checkout|confirm order|place order)\b/i;

/** Classify the intent of a sentence or a model confirmation message. */
export function classifyIntent(text: string): RiskAssessment {
  const s = String(text || '');
  if (!s.trim()) return { risky: false };
  if (PAYMENT_PATTERN.test(s)) return { risky: true, category: 'payment', reason: 'payment' };
  if (SHELL_PATTERN.test(s)) return { risky: true, category: 'shell', reason: 'shell' };
  if (DELETE_PATTERN.test(s)) return { risky: true, category: 'delete', reason: 'delete' };
  if (SEND_PATTERN.test(s)) return { risky: true, category: 'send', reason: 'send' };
  return { risky: false };
}

/**
 * Classify a keyboard shortcut. Delete keys are destructive. Enter can send,
 * submit, or confirm, so it is treated as a send-class action.
 */
export function classifyKeys(keys: string): RiskAssessment {
  const parts = String(keys || '')
    .toUpperCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.some((p) => p === 'DELETE' || p === 'DEL')) {
    return { risky: true, category: 'delete', reason: 'delete-key' };
  }
  if (parts.some((p) => p === 'ENTER' || p === 'RETURN')) {
    return { risky: true, category: 'send', reason: 'enter-key' };
  }
  return { risky: false };
}

/** Does the risk category have review turned on in settings? */
export function shouldReviewRisk(risk: RiskAssessment, toggles: SafetyToggles): boolean {
  if (!risk.risky || !risk.category) return false;
  switch (risk.category) {
    case 'delete':
      return toggles.confirmDelete;
    case 'send':
      return toggles.confirmSend;
    case 'payment':
      return toggles.confirmPayment;
    case 'shell':
      return toggles.confirmShell;
    case 'model':
      return toggles.confirmModelRequest;
    default:
      return false;
  }
}

export function riskMessage(category: RiskCategory | undefined, typedSinceEnter = false): string {
  switch (category) {
    case 'delete':
      return 'Review before deleting. This cannot be undone.';
    case 'send':
      return typedSinceEnter
        ? 'Review before pressing Enter. This may send or submit what was typed.'
        : 'Review before pressing Enter. This may send, submit, or confirm.';
    case 'payment':
      return 'Review before continuing. This may place an order or send a payment.';
    case 'shell':
      return 'Review before running a terminal command. It can change system files or settings.';
    default:
      return 'Review before continuing.';
  }
}

/**
 * Turn a model-requested `confirm` action into a risk assessment. An explicit
 * category wins. Otherwise infer it from the message. Fall back to the model
 * category so the app still asks the user.
 */
export function assessConfirmAction(raw: Record<string, unknown>): RiskAssessment {
  const message = typeof raw.message === 'string' ? raw.message : '';
  const explicit = typeof raw.category === 'string' ? raw.category.toLowerCase() : '';
  if (explicit === 'delete' || explicit === 'send' || explicit === 'payment' || explicit === 'shell') {
    return { risky: true, category: explicit, reason: message || explicit };
  }
  const inferred = classifyIntent(message);
  if (inferred.risky && inferred.category) return { ...inferred, reason: message || inferred.reason };
  return { risky: true, category: 'model', reason: message || 'model-request' };
}
