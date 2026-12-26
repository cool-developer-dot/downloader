import { useState, type ReactNode } from 'react';

import { SheetFrame } from '@/browser/startup/components/SheetFrame';
import { DsText } from '@/design';
import { useTranslation } from '@/localization';
import { PinPad } from '@/screens/private/PinPad';
import { EMPTY_PIN_PAD, reducePinPad, type PinPadKey } from '@/screens/private/pin-pad';

import { checkParentalPin, hasParentalPin, setParentalPin } from './kids-mode';

type Asked = { step: 'check' | 'new' | 'repeat'; first?: string; answer: (ok: boolean) => void };

/**
 * The parental PIN's sheet (guide #690). `check` asks for the PIN (at once "yes" when none is set), `create` asks for a
 * new one twice. `sheet` must be rendered once by the screen.
 */
export function useParentalPin(): { check: () => Promise<boolean>; create: () => Promise<boolean>; sheet: ReactNode } {
  const { t } = useTranslation();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [pad, setPad] = useState(EMPTY_PIN_PAD);
  const [message, setMessage] = useState<string | null>(null);

  const ask = (step: Asked['step']) =>
    new Promise<boolean>((answer) => {
      setPad(EMPTY_PIN_PAD);
      setMessage(null);
      setAsked({ step, answer });
    });
  const done = (ok: boolean) => {
    asked?.answer(ok);
    setAsked(null);
  };
  const wrong = (text: string) => {
    setPad((current) => reducePinPad(current, { type: 'wrong' }).state);
    setMessage(text);
  };

  const typed = async (pin: string) => {
    if (!asked) return;
    if (asked.step === 'check') {
      const result = await checkParentalPin(pin);
      if (result === 'ok') done(true);
      else wrong(t(result === 'wait' ? 'settingsGuide.pinWait' : 'settingsGuide.pinWrong'));
    } else if (asked.step === 'new') {
      setAsked({ ...asked, step: 'repeat', first: pin });
      setPad(EMPTY_PIN_PAD);
      setMessage(null);
    } else if (pin === asked.first) {
      await setParentalPin(pin);
      done(true);
    } else {
      setAsked({ ...asked, step: 'new', first: undefined });
      wrong(t('settingsGuide.pinNoMatch'));
    }
  };
  const onKey = (key: PinPadKey) => {
    const step = reducePinPad(pad, { type: 'key', key });
    setPad(step.state);
    setMessage(null);
    if (step.complete) void typed(step.complete);
  };

  const step = asked?.step ?? 'check';
  const sheet = (
    <SheetFrame visible={asked != null} title={t('guide.f690')} onClose={() => done(false)} testID="parental-pin-sheet">
      <DsText variant="body" align="center" style={{ marginBottom: 14 }}>
        {step === 'check'
          ? t('settingsGuide.pinCheck')
          : step === 'new'
            ? t('settingsGuide.pinNew')
            : t('settingsGuide.pinRepeat')}
      </DsText>
      <PinPad state={pad} onKey={onKey} biometricOffered={false} message={message} testID="parental-pin" />
    </SheetFrame>
  );
  return { check: () => (hasParentalPin() ? ask('check') : Promise.resolve(true)), create: () => ask('new'), sheet };
}
