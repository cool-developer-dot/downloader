import { memo, useEffect, useRef, useState } from 'react';
import { View, type TextInput } from 'react-native';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { PasswordField } from '@/components/inputs/PasswordField';
import { TextField } from '@/components/inputs/TextField';
import { showAppDialog } from '@/components/modals/app-dialog';
import { DsButton, DsRow, DsRowGroup, DsText } from '@/design';
import { credentialsProblem } from '@/downloads/v2/download-auth';
import { deleteLogin, readSavedLogins, saveLogin, siteLabel, siteOfAddress, useSavedLogins } from '@/downloads/v2/saved-logins';
import { useTranslation } from '@/localization';

import { announce } from './add-download-actions';

/** #487 Saved Credentials: the sites with a saved user name and password; add one, or tap one to delete it. */
export const SavedLoginsSheet = memo(function SavedLoginsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const logins = useSavedLogins((state) => state.logins);
  const [adding, setAdding] = useState(false);
  const [site, setSite] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<'site' | 'login' | null>(null);
  const usernameRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  // What was typed never outlives the sheet.
  useEffect(() => {
    if (visible) void readSavedLogins();
    setAdding(false);
    setSite('');
    setUsername('');
    setPassword('');
    setProblem(null);
  }, [visible]);

  const save = async () => {
    if (!siteOfAddress(site)) return setProblem('site');
    if (credentialsProblem(username, password)) return setProblem('login');
    const saved = await saveLogin(site, { username, password });
    announce(t(saved ? 'downloadSignIn.saved' : 'downloadSignIn.saveFailed'));
    if (!saved) return;
    setAdding(false);
    setSite('');
    setUsername('');
    setPassword('');
  };
  const remove = async (origin: string) => {
    const yes = await showAppDialog({
      title: t('downloadSignIn.deleteTitle', { site: siteLabel(origin) }),
      message: t('downloadSignIn.deleteText'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
    });
    if (yes && !(await deleteLogin(origin))) announce(t('downloadSignIn.saveFailed'));
  };

  return (
    <SheetFrame visible={visible} title={t('guide.f487')} onClose={onClose} testID="saved-logins">
      <View style={{ gap: 14 }}>
        <DsText variant="body">{t('downloadSignIn.savedText')}</DsText>
        {logins.length > 0 ? (
          <DsRowGroup>
            {logins.map((login) => (
              <DsRow
                key={login.origin}
                icon="lock"
                title={siteLabel(login.origin)}
                subtitle={login.username}
                trailing="none"
                onPress={() => void remove(login.origin)}
                accessibilityHint={t('downloadSignIn.deleteHint')}
                testID={`saved-login-${siteLabel(login.origin)}`}
              />
            ))}
          </DsRowGroup>
        ) : (
          <DsText variant="rowSub">{t('downloadSignIn.savedNone')}</DsText>
        )}
        {adding ? (
          <View style={{ gap: 10 }}>
            <TextField
              label={t('downloadSignIn.site')}
              value={site}
              onChangeText={(value) => {
                setSite(value);
                setProblem(null);
              }}
              placeholder="files.example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              error={problem === 'site' ? t('downloadSignIn.siteInvalid') : undefined}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => usernameRef.current?.focus()}
              testID="saved-login-site"
            />
            <TextField
              ref={usernameRef}
              label={t('downloadSignIn.username')}
              value={username}
              onChangeText={(value) => {
                setUsername(value);
                setProblem(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={256}
              error={problem === 'login' ? t(username ? 'downloadSignIn.invalidCharacters' : 'downloadSignIn.usernameRequired') : undefined}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordRef.current?.focus()}
              testID="saved-login-username"
            />
            <PasswordField
              ref={passwordRef}
              label={t('downloadSignIn.password')}
              value={password}
              onChangeText={setPassword}
              maxLength={256}
              returnKeyType="done"
              onSubmitEditing={() => void save()}
              testID="saved-login-password"
            />
            <DsButton label={t('common.save')} onPress={() => void save()} testID="saved-login-save" />
          </View>
        ) : (
          <DsButton label={t('downloadSignIn.add')} variant="secondary" icon="plus" onPress={() => setAdding(true)} testID="saved-login-add" />
        )}
      </View>
    </SheetFrame>
  );
});
