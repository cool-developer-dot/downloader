/**
 * The questions the Files screens ask: which files, which folder, a name, one of several choices. Each is a function
 * that resolves with the answer (null: backed out); `AskHost`, mounted once, shows them.
 */
import { memo, useState } from 'react';
import { View } from 'react-native';

import { TextField } from '@/components/inputs/TextField';
import { AppModal } from '@/components/modals/AppModal';
import { DsButton, DsText } from '@/design';
import { createFolder, FilesError, folderPath, type FileEntry, type FolderEntry } from '@/files/api';
import { ROOT_FOLDER } from '@/files/ui/files-extras';
import { translate, useTranslation } from '@/localization';
import { ChoiceSheet } from '@/screens/settings/browser-settings/ChoiceSheet';
import { createStore } from '@/store/shared/create-store';

import { announce } from './announce';
import { PickFilesModal } from './components/PickFilesModal';
import { listAllFilesAndFolders } from './hooks/use-files-data';

type FilesQuestion = { title: string; filter?: (file: FileEntry) => boolean; multiple?: boolean; empty?: string };
type TextQuestion = { title: string; label: string; value?: string; note?: string; secure?: boolean; confirm?: string; allowEmpty?: boolean; keyboard?: 'default' | 'number-pad' };
type ChoiceQuestion = { title: string; options: readonly { value: string; label: string }[]; selected?: string };
type Question =
  | ({ kind: 'files'; answer: (files: FileEntry[] | null) => void } & FilesQuestion)
  | ({ kind: 'text'; answer: (text: string | null) => void } & TextQuestion)
  | ({ kind: 'choice'; answer: (value: string | null) => void } & ChoiceQuestion);

const useQuestion = createStore<{ question: Question | null }>()(() => ({ question: null }));
const put = (question: Question) => {
  // A question still open is answered with "backed out": two at once can't be shown.
  useQuestion.getState().question?.answer(null);
  useQuestion.setState({ question });
};
const closeWith =
  <T,>(resolve: (value: T) => void) =>
  (value: T) => {
    useQuestion.setState({ question: null });
    resolve(value);
  };

export const pickFiles = (question: FilesQuestion) =>
  new Promise<FileEntry[] | null>((resolve) => put({ kind: 'files', multiple: true, ...question, answer: closeWith(resolve) }));
export const pickFile = async (question: FilesQuestion): Promise<FileEntry | null> => (await pickFiles({ ...question, multiple: false }))?.[0] ?? null;
export const askText = (question: TextQuestion) => new Promise<string | null>((resolve) => put({ kind: 'text', ...question, answer: closeWith(resolve) }));
export const askChoice = <T extends string>(question: { title: string; options: readonly { value: T; label: string }[]; selected?: T }) =>
  new Promise<T | null>((resolve) => put({ kind: 'choice', ...question, answer: closeWith((value: string | null) => resolve(value as T | null)) }));

export type PickedFolder = { id: string | null; name: string };

/** Every folder with its path ("Movies › 2026"), in order. */
export async function folderChoices(): Promise<{ value: string; label: string }[]> {
  const { folders } = await listAllFilesAndFolders();
  const byId = new Map(folders.map((folder) => [folder.id, folder] as const));
  const pathOf = (folder: FolderEntry): string => {
    const parent = folder.parentId ? byId.get(folder.parentId) : undefined;
    return parent ? `${pathOf(parent)} › ${folder.name}` : folder.name;
  };
  return folders.map((folder) => ({ value: folder.id, label: pathOf(folder) })).sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }));
}

const NEW_FOLDER = 'new';

/** One of VidoraX's folders, the top level, or a new one. */
export async function pickFolder(title: string): Promise<PickedFolder | null> {
  const folders = await folderChoices();
  const picked = await askChoice({
    title,
    options: [{ value: ROOT_FOLDER, label: translate('filesTab.title') }, ...folders, { value: NEW_FOLDER, label: translate('fileManager.newFolderHere') }],
  });
  if (!picked) return null;
  if (picked === ROOT_FOLDER) return { id: null, name: translate('filesTab.title') };
  if (picked !== NEW_FOLDER) return { id: picked, name: (await folderPath(picked)).pop()?.name ?? '' };
  const created = await makeFolder(null);
  return created && { id: created.id, name: created.name };
}

/** Asks for a name and makes the folder; says why when it can't. */
export async function makeFolder(parentId: string | null): Promise<FolderEntry | null> {
  const name = await askText({ title: translate('downloads.newFolder'), label: translate('downloads.folderName'), confirm: translate('common.create') });
  if (name == null) return null;
  try {
    return await createFolder(name, parentId);
  } catch (error) {
    const code = error instanceof FilesError ? error.code : null;
    announce(translate(code === 'NAME_TAKEN' ? 'fileManager.folderNameTaken' : code === 'INVALID_NAME' ? 'files.emptyFolderName' : code === 'TOO_DEEP' ? 'filesGuide.tooDeep' : 'errors.unexpected'));
    return null;
  }
}

export const AskHost = memo(function AskHost() {
  const question = useQuestion((state) => state.question);
  if (question?.kind === 'files') {
    return <PickFilesModal title={question.title} filter={question.filter} multiple={question.multiple} empty={question.empty} onPick={question.answer} />;
  }
  if (question?.kind === 'choice') {
    return <ChoiceSheet visible title={question.title} options={[...question.options]} value={question.selected ?? ''} onSelect={question.answer} onClose={() => question.answer(null)} testID="files-ask-choice" />;
  }
  return question ? <TextQuestionModal key={question.title} {...question} /> : null;
});

function TextQuestionModal({ title, label, value = '', note, secure, confirm, allowEmpty, keyboard, answer }: Extract<Question, { kind: 'text' }>) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  const ready = allowEmpty === true || draft.trim().length > 0;
  return (
    <AppModal visible onClose={() => answer(null)} title={title} showCloseButton testID="files-ask-text">
      <View style={{ gap: 12 }}>
        {note ? <DsText variant="body">{note}</DsText> : null}
        <TextField
          label={label}
          value={draft}
          onChangeText={setDraft}
          autoFocus
          secureTextEntry={secure}
          keyboardType={keyboard}
          autoCapitalize="none"
          onSubmitEditing={() => ready && answer(secure ? draft : draft.trim())}
          returnKeyType="done"
          testID="files-ask-text-input"
        />
        <DsButton label={confirm ?? t('common.ok')} disabled={!ready} fullWidth onPress={() => answer(secure ? draft : draft.trim())} testID="files-ask-text-ok" />
      </View>
    </AppModal>
  );
}
