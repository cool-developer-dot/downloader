import { memo, useState } from 'react';
import { View } from 'react-native';

import { TextField } from '@/components/inputs/TextField';
import { AppModal } from '@/components/modals/AppModal';
import { DsButton, DsButtonRow, DsText } from '@/design';
import { guideKey } from '@/guide';
import { useTranslation } from '@/localization';

export type VideoNotesModalProps = {
  visible: boolean;
  initialText: string;
  maxLength: number;
  /** An empty text removes the note. */
  onSave: (text: string) => void;
  onClose: () => void;
};

/** #727 Video Notes: the user's own text about this video. */
export const VideoNotesModal = memo(function VideoNotesModal(props: VideoNotesModalProps) {
  return props.visible ? <VideoNotesForm {...props} /> : null;
});

function VideoNotesForm({ initialText, maxLength, onSave, onClose }: VideoNotesModalProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initialText);
  const title = t(guideKey('f727'));
  return (
    <AppModal visible onClose={onClose} title={title} testID="player-notes-modal">
      <View style={{ gap: 12 }}>
        <DsText variant="rowSub">{t('playerGuide.notesHint')}</DsText>
        <TextField
          value={draft}
          onChangeText={setDraft}
          maxLength={maxLength}
          multiline
          inputStyle={{ minHeight: 120, maxHeight: 220, textAlignVertical: 'top' }}
          accessibilityLabel={title}
          testID="player-notes-field"
        />
        <DsButtonRow>
          <DsButton label={t('common.save')} flex onPress={() => onSave(draft)} testID="player-notes-save" />
          <DsButton label={t('common.cancel')} variant="secondary" flex onPress={onClose} testID="player-notes-cancel" />
        </DsButtonRow>
      </View>
    </AppModal>
  );
}
