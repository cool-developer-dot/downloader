import { showAppDialog } from '@/components/modals/app-dialog';
import { translate } from '@/localization/translate';

/**
 * Design rows "Floating widget": a window over other apps needs `SYSTEM_ALERT_WINDOW` (Display over other apps), a
 * restricted permission VidoraX doesn't use (ROADMAP rules). Tapping the row says so and offers what does show
 * download progress outside the app: the home-screen widget (the notification always does).
 */
export function explainFloatingWidget(onAddHomeWidget: () => void): void {
  void showAppDialog({
    title: translate('lightNotifications.floatingWidgetTitle'),
    message: translate('lightNotifications.floatingWidgetMessage'),
    confirmLabel: translate('lightNotifications.floatingWidgetAction'),
    cancelLabel: translate('common.cancel'),
    variant: 'warning',
  }).then((confirmed) => {
    if (confirmed) onAddHomeWidget();
  });
}
