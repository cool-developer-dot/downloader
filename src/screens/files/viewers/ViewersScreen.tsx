import { memo, useState } from 'react';

import { PDF_CHOICES, type PdfChoice } from '@/browser/capture/capture-core';
import { classifyScan } from '@/browser/share-qr/qr-code';
import { copyScannedText, openScannedUrl, searchScannedText } from '@/browser/share-qr/share-qr.service';
import type { FileEntry } from '@/files/ui/files-index';
import { viewerOf, type ViewerKind } from '@/files/ui/viewers';
import { GuideScreen, useGuideInfo, type GuideBindings } from '@/guide';
import { useTranslation, type TranslationKey } from '@/localization';
import { fileDetailsPath, fileViewPath, navigation, routePaths } from '@/navigation';
import { scanLinkFromQr } from '@/screens/downloads/add/add-download-actions';
import { useSettingsStore } from '@/store/settings';

import { announceOpen, stoppedByReadOnly } from '../announce';
import { askChoice, pickFile } from '../ask';
import { PlacesSheet, type Places } from '../browse/PlacesSheet';
import { openFileEntry } from '../open-file';
import { isPdf, mergeOrSplitPdf } from './pdf-pages';

const PDF_LABELS: Record<PdfChoice, TranslationKey> = {
  ask: 'browserCapture.pdfSettingAsk',
  viewer: 'browserCapture.pdfSettingViewer',
  download: 'browserCapture.pdfSettingDownload',
  external: 'browserCapture.pdfSettingExternal',
};
const shows = (kind: ViewerKind) => (file: FileEntry) => viewerOf(file.fileName, file.mimeType) === kind;
const isText = (file: FileEntry) => shows('text')(file) || shows('code')(file);
const inBrowser = (open: () => void) => () => {
  open();
  navigation.navigate(routePaths.browser);
};
const isMedia = (file: FileEntry) => file.fileType === 'video' || file.fileType === 'audio';

/**
 * Guide screen 60 "PDF viewer" (`/files/viewers`): every way VidoraX shows, edits or scans a file. Each viewer asks for
 * a file it can open; a file tapped in Files goes to the same viewer by itself.
 */
export const ViewersScreen = memo(function ViewersScreen() {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<Places | null>(null);
  const { info, sheet: infoSheet } = useGuideInfo();
  const pdfChoice = useSettingsStore((state) => state.pdfOpenChoice ?? 'ask');
  const updateSetting = useSettingsStore((state) => state.updateSetting);

  const pickThen = (id: string, then: (file: FileEntry) => void, filter?: (file: FileEntry) => boolean) => () =>
    void pickFile({ title: t(`guide.${id}` as TranslationKey), filter, empty: t('filesGuide.viewersNone') }).then((file) => file && then(file));
  const view = (id: string, filter?: (file: FileEntry) => boolean, as?: Parameters<typeof fileViewPath>[1], more = '') =>
    pickThen(id, (file) => navigation.push(`${fileViewPath(file.id, as)}${more}`), filter);
  const open = (id: string, filter: (file: FileEntry) => boolean) => pickThen(id, (file) => void openFileEntry(file, [file.id]).then((result) => announceOpen(result, t)), filter);
  const edit = (id: string) => () => stoppedByReadOnly() || view(id, shows('image'), 'picture')();

  const scan = async () => {
    const text = await scanLinkFromQr();
    if (!text) return;
    const found = classifyScan(text);
    setSheet({
      title: t('guide.f877'),
      places: [
        found.kind === 'url'
          ? { id: 'open', icon: 'globe', label: t('filesGuide.qrOpen'), sub: text, open: inBrowser(() => openScannedUrl(found.url)) }
          : { id: 'search', icon: 'search', label: t('filesGuide.qrSearch'), sub: text, open: inBrowser(() => searchScannedText(text)) },
        { id: 'copy', icon: 'copy', label: t('fileManager.copy'), open: () => void copyScannedText(text) },
      ],
    });
  };
  const choosePdf = async () => {
    const picked = await askChoice({ title: t('browserCapture.pdfSetting'), options: PDF_CHOICES.map((value) => ({ value, label: t(PDF_LABELS[value]) })), selected: pdfChoice });
    if (picked) updateSetting('pdfOpenChoice', picked);
  };

  const bindings: GuideBindings<60> = {
    f864: { onPress: view('f864', shows('image')) },
    f865: { onPress: view('f865', shows('image'), 'image', '&slideshow=1') },
    f866: { onPress: open('f866', isMedia) },
    f867: { onPress: open('f867', isPdf) },
    f868: { onPress: view('f868', isText, 'text', '&edit=1') },
    f869: { onPress: view('f869', isText, 'code') },
    f870: { onPress: view('f870', shows('epub'), 'epub') },
    f967: { onPress: view('f967', undefined, 'hex') },
    f960: { onPress: pickThen('f960', (file) => navigation.push(fileDetailsPath(file.id))) },
    f874: { onPress: edit('f874') },
    f875: { onPress: edit('f875') },
    f876: { onPress: info('f876', 'filesGuide.zoomText', { label: 'guide.f864', run: view('f864', shows('image')) }) },
    f877: { onPress: () => void scan() },
    f880: { onPress: () => void mergeOrSplitPdf() },
    f264: { onPress: open('f264', isPdf), note: t('filesGuide.pdfViewerNote') },
    f265: { onPress: () => void choosePdf(), value: t(PDF_LABELS[pdfChoice]), note: t('filesGuide.pdfChoiceNote') },
  };
  return (
    <GuideScreen screen={60} bindings={bindings} title={t('filesGuide.viewersTitle')} edges={['top', 'bottom']} testID="files-viewers-screen">
      <PlacesSheet sheet={sheet} onClose={() => setSheet(null)} />
      {infoSheet}
    </GuideScreen>
  );
});
