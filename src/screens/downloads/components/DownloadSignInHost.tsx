import { memo, useCallback, useEffect, useRef, useState } from 'react';

import type { DownloadCredentials } from '@modules/vidorax-media/src/VidoraMedia.types';

import { Box } from '@/components/base/Box';
import { Text } from '@/components/base/Text';
import { Button } from '@/components/buttons/Button';
import { PasswordField } from '@/components/inputs/PasswordField';
import { Switch } from '@/components/inputs/Switch';
import { TextField } from '@/components/inputs/TextField';
import { AppModal } from '@/components/modals/AppModal';
import {
  credentialsProblem,
  setDownloadSignInPrompt,
  signInHost,
  type CredentialsProblem,
  type SignInRequest,
} from '@/downloads/v2/download-auth';
import { saveLogin } from '@/downloads/v2/saved-logins';
import { useTranslation, type TranslationKey } from '@/localization';

type Pending = SignInRequest & { resolve: (answer: DownloadCredentials | null) => void };

const PROBLEM_KEYS: Record<CredentialsProblem, TranslationKey> = {
  USERNAME_REQUIRED: 'downloadSignIn.usernameRequired',
  USERNAME_COLON: 'downloadSignIn.usernameColon',
  TOO_LONG: 'downloadSignIn.tooLong',
  CONTROL_CHARACTERS: 'downloadSignIn.invalidCharacters',
};

/**
 * Authentication Support (#299): the app-wide "Sign in to download" dialog. What the user types stays in this
 * component's state only; it is handed to the one waiting call and cleared as soon as the dialog closes. With "Save this
 * login" on it also goes to the phone's secure store (#487).
 */
export const DownloadSignInHost = memo(function DownloadSignInHost() {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Pending | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [save, setSave] = useState(false);
  const [problem, setProblem] = useState<CredentialsProblem | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const close = useCallback((answer: DownloadCredentials | null) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    setUsername('');
    setPassword('');
    setSave(false);
    setProblem(null);
    current?.resolve(answer);
  }, []);

  useEffect(() => {
    setDownloadSignInPrompt(
      (request) =>
        new Promise<DownloadCredentials | null>((resolve) => {
          // One dialog at a time: a second request while one is open is answered "no".
          if (pendingRef.current) {
            resolve(null);
            return;
          }
          const next: Pending = { ...request, resolve };
          pendingRef.current = next;
          // Asked again: the saved password was wrong, so the new one takes its place.
          setUsername(request.username ?? '');
          setSave(request.username != null);
          setPending(next);
        }),
    );
    return () => {
      setDownloadSignInPrompt(null);
      pendingRef.current?.resolve(null);
      pendingRef.current = null;
    };
  }, []);

  const submit = useCallback(() => {
    const found = credentialsProblem(username, password);
    if (found) {
      setProblem(found);
      return;
    }
    if (save && pendingRef.current) void saveLogin(pendingRef.current.origin, { username, password });
    close({ username, password });
  }, [close, password, save, username]);

  if (!pending) {
    return null;
  }

  const host = signInHost(pending.origin);
  return (
    <AppModal
      visible
      title={t('downloadSignIn.title')}
      subtitle={t('downloadSignIn.message', { host })}
      onClose={() => close(null)}
      testID="download-sign-in">
      <Box gap={12}>
        {pending.realm ? (
          <Text variant="caption" color="textSecondary" numberOfLines={2}>
            {t('downloadSignIn.realm', { realm: pending.realm })}
          </Text>
        ) : null}
        <TextField
          label={t('downloadSignIn.username')}
          value={username}
          onChangeText={(value) => {
            setUsername(value);
            setProblem(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          maxLength={256}
          error={problem && problem !== 'TOO_LONG' ? t(PROBLEM_KEYS[problem]) : undefined}
          testID="download-sign-in-username"
        />
        <PasswordField
          label={t('downloadSignIn.password')}
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setProblem(null);
          }}
          maxLength={256}
          error={problem === 'TOO_LONG' ? t(PROBLEM_KEYS[problem]) : undefined}
          onSubmitEditing={submit}
          testID="download-sign-in-password"
        />
        <Box row rtlRow center gap={12}>
          <Text variant="bodySmall" style={{ flex: 1 }}>
            {t('downloadSignIn.save')}
          </Text>
          <Switch value={save} onValueChange={setSave} accessibilityLabel={t('downloadSignIn.save')} testID="download-sign-in-save" />
        </Box>
        <Text variant="caption" color="textSecondary">
          {t(/^ftp:/.test(pending.origin) ? 'downloadSignIn.ftpNote' : save ? 'downloadSignIn.privacySaved' : 'downloadSignIn.privacy')}
        </Text>
        <Box row rtlRow gap={12}>
          <Box flex={1}>
            <Button
              title={t('common.cancel')}
              variant="outline"
              onPress={() => close(null)}
              fullWidth
              testID="download-sign-in-cancel"
            />
          </Box>
          <Box flex={1}>
            <Button title={t('downloadSignIn.submit')} onPress={submit} fullWidth testID="download-sign-in-submit" />
          </Box>
        </Box>
      </Box>
    </AppModal>
  );
});
