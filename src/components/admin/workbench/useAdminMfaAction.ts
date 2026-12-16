'use client';

import { useEffect, useRef, useState } from 'react';
import {
  isAdminMfaStepUpResponse,
  useAdminMfaStepUp,
  type AdminStepUpActionType,
} from '@/components/admin/AdminMfaStepUpDialog';
import { useToast } from '@/context/ToastContext';
import {
  ADMIN_AUTHENTICATOR_POLICY_ERROR,
  ADMIN_AUTHENTICATOR_SETUP_HREF,
  ADMIN_AUTHENTICATOR_SETUP_MESSAGE,
} from './admin-error-messages';

export type AdminMfaActionResponse = {
  status: number;
  error?: unknown;
};

/** Return the HTTP status and the parsed API error alongside any caller data. */
export type AdminMfaAction<T extends AdminMfaActionResponse> = (grantToken?: string) => Promise<T>;

export type AdminMfaActionResult<T extends AdminMfaActionResponse> =
  | { kind: 'response'; response: T }
  | { kind: 'authenticator-required'; response: T; message: string; href: typeof ADMIN_AUTHENTICATOR_SETUP_HREF }
  | { kind: 'cancelled' }
  | { kind: 'busy' };

export type AdminMfaActionOptions = {
  action?: AdminStepUpActionType;
  toastOnAuthenticatorRequired?: boolean;
};

type ActiveAction = {
  cancel?: () => void;
  dialogShown?: boolean;
};

export function useAdminMfaAction({
  action: stepUpActionType = 'admin_sensitive',
  toastOnAuthenticatorRequired = true,
}: AdminMfaActionOptions = {}) {
  const { begin, dialog: mfaDialog } = useAdminMfaStepUp(stepUpActionType);
  const { show } = useToast();
  const [mfaPending, setMfaPending] = useState(false);
  const active = useRef<ActiveAction | null>(null);
  const dialogOpen = mfaDialog != null;

  useEffect(() => {
    const action = active.current;
    if (!action?.cancel) return;
    if (dialogOpen) action.dialogShown = true;
    else if (action.dialogShown) action.cancel();
  }, [dialogOpen]);

  useEffect(() => () => {
    const action = active.current;
    active.current = null;
    action?.cancel?.();
  }, []);

  function bindingRequired(response: AdminMfaActionResponse): boolean {
    return response.status === 403 && response.error === ADMIN_AUTHENTICATOR_POLICY_ERROR;
  }

  function complete<T extends AdminMfaActionResponse>(response: T): AdminMfaActionResult<T> {
    if (!bindingRequired(response)) return { kind: 'response', response };
    if (toastOnAuthenticatorRequired) show(ADMIN_AUTHENTICATOR_SETUP_MESSAGE, 'info');
    return {
      kind: 'authenticator-required',
      response,
      message: ADMIN_AUTHENTICATOR_SETUP_MESSAGE,
      href: ADMIN_AUTHENTICATOR_SETUP_HREF,
    };
  }

  async function runWithMfa<T extends AdminMfaActionResponse>(run: AdminMfaAction<T>): Promise<AdminMfaActionResult<T>> {
    if (active.current) return { kind: 'busy' };
    const action: ActiveAction = {};
    active.current = action;
    setMfaPending(true);

    try {
      const response = await run();
      if (active.current !== action) return { kind: 'cancelled' };
      if (bindingRequired(response) || !isAdminMfaStepUpResponse(response.status, response.error)) {
        return complete(response);
      }

      return await new Promise<AdminMfaActionResult<T>>((resolve, reject) => {
        action.cancel = () => resolve({ kind: 'cancelled' });
        void begin(async (grantToken) => {
          if (active.current !== action || !action.cancel) return;
          action.cancel = undefined;
          try {
            const replay = await run(grantToken);
            resolve(active.current === action ? complete(replay) : { kind: 'cancelled' });
          } catch (error) {
            // Propagate to the caller while allowing the shared dialog to reset.
            reject(error);
          }
        }).catch(reject);
      });
    } finally {
      if (active.current === action) {
        active.current = null;
        setMfaPending(false);
      }
    }
  }

  return { runWithMfa, mfaDialog, mfaPending };
}
