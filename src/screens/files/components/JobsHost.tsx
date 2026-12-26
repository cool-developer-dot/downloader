import { memo } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { Pressable } from '@/components/base/Pressable';
import { ds, DsButton, DsCard, DsIconButton, DsProgressBar, DsText } from '@/design';
import { useClashQuestion } from '@/files/ops/file-ops';
import { clearFinishedJobs, isActive, pauseJob, resumeJob, stopJob, useFileJobs, type FileJob, type JobKind, type JobState } from '@/files/ops/jobs';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation, type TranslationKey } from '@/localization';
import { createStore } from '@/store/shared/create-store';

import { AskHost } from '../ask';
import { CanvasHost } from '../viewers/canvas';
import { NameClashDialog } from './NameClashDialog';

const KIND: Record<JobKind, TranslationKey> = {
  copy: 'filesGuide.jobCopy',
  move: 'filesGuide.jobMove',
  compress: 'filesGuide.jobCompress',
  extract: 'filesGuide.jobExtract',
  split: 'filesGuide.jobSplit',
  join: 'filesGuide.jobJoin',
  picture: 'filesGuide.jobPicture',
  check: 'filesGuide.jobCheck',
  clean: 'filesGuide.jobClean',
};
const STATE: Record<Exclude<JobState, 'running'>, TranslationKey> = {
  waiting: 'filesGuide.jobWaiting',
  paused: 'filesGuide.jobPaused',
  done: 'filesGuide.jobDone',
  failed: 'filesGuide.jobFailed',
  stopped: 'filesGuide.jobStopped',
};

const useSheet = createStore<{ open: boolean }>()(() => ({ open: false }));
/** #798 Operation queue: everything running, waiting and just finished. */
export const openJobsSheet = () => useSheet.setState({ open: true });

const percentOf = (job: FileJob) => (job.total > 0 ? Math.min(100, Math.floor((job.done / job.total) * 100)) : job.state === 'done' ? 100 : 0);

const JobLine = memo(function JobLine({ job }: { job: FileJob }) {
  const { t, rtl } = useTranslation();
  const percent = percentOf(job);
  const state = job.state === 'running' ? `${percent}%` : t(STATE[job.state]);
  return (
    <View style={{ gap: 6 }} testID={`files-job-${job.id}`}>
      <View style={{ flexDirection: rtl.rowDirection, alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <DsText variant="bodyStrong" numberOfLines={1}>
            {job.name}
          </DsText>
          <DsText variant="rowSub">{`${t(KIND[job.kind])} · ${state}`}</DsText>
        </View>
        {job.state === 'paused' ? (
          <DsIconButton icon="play" accessibilityLabel={t('common.resume')} onPress={() => resumeJob(job.id)} testID={`files-job-${job.id}-resume`} />
        ) : isActive(job) ? (
          <DsIconButton icon="pause" accessibilityLabel={t('common.pause')} onPress={() => pauseJob(job.id)} testID={`files-job-${job.id}-pause`} />
        ) : null}
        {isActive(job) ? <DsIconButton icon="x" accessibilityLabel={t('common.cancel')} onPress={() => stopJob(job.id)} testID={`files-job-${job.id}-stop`} /> : null}
      </View>
      {isActive(job) ? <DsProgressBar progress={percent / 100} /> : null}
    </View>
  );
});

/** The job at work in a small card over the tab bar; a tap opens the queue. Jobs that finish quickly never show it. */
function JobsBar() {
  const theme = useTheme();
  const { t } = useTranslation();
  const jobs = useFileJobs((state) => state.jobs);
  const active = jobs.filter(isActive);
  const current = active.find((job) => job.state !== 'waiting') ?? active[0];
  if (!current || (current.done === 0 && active.length === 1)) return null;
  return (
    <Animated.View entering={FadeInDown} exiting={FadeOutDown} style={{ position: 'absolute', left: ds.space.screenX, right: ds.space.screenX, bottom: 96 }}>
      <Pressable onPress={openJobsSheet} accessibilityRole="button" accessibilityLabel={t('guide.f798')} testID="files-jobs-bar">
        <DsCard style={{ ...ds.shadow.fab, backgroundColor: theme.colors.card }}>
          <JobLine job={current} />
        </DsCard>
      </Pressable>
    </Animated.View>
  );
}

function JobsSheet() {
  const { t } = useTranslation();
  const open = useSheet((state) => state.open);
  const jobs = useFileJobs((state) => state.jobs);
  const close = () => useSheet.setState({ open: false });
  return (
    <SheetFrame
      visible={open}
      title={t('guide.f798')}
      onClose={close}
      testID="files-jobs-sheet"
      footer={jobs.some((job) => !isActive(job)) ? <DsButton label={t('filesGuide.jobsClear')} variant="secondary" fullWidth onPress={clearFinishedJobs} testID="files-jobs-clear" /> : undefined}>
      <View style={{ gap: 14 }}>
        <DsText variant="body">{t('filesGuide.jobsNote')}</DsText>
        {jobs.length === 0 ? <DsText variant="rowSub">{t('filesGuide.jobsNone')}</DsText> : [...jobs].reverse().map((job) => <JobLine key={job.id} job={job} />)}
      </View>
    </SheetFrame>
  );
}

function ClashHost() {
  const question = useClashQuestion((state) => state.question);
  return <NameClashDialog pending={question} onAnswer={(choice, forAll) => question?.answer({ choice, forAll })} />;
}

/** What the Files screens show over any screen: their questions, two files with one name, and the running work. */
export const FilesHost = memo(function FilesHost() {
  return (
    <>
      <JobsBar />
      <JobsSheet />
      <AskHost />
      <ClashHost />
      <CanvasHost />
    </>
  );
});
