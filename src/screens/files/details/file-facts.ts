/** What the File details screen reads out of a file itself: photo data (#828), and an app's own data (#830). */
import { androidVersionOf, readApk } from '@/files/info/apk-info';
import { readExif } from '@/files/info/exif';
import { reading } from '@/files/ops/bytes';
import type { FileEntry } from '@/files/ui/files-index';
import { translate } from '@/localization';

export type Fact = { label: string; value: string };

/** Facts as the rows of a `PlacesSheet`. */
export const factPlaces = (list: readonly Fact[]) => list.map(({ label, value }) => ({ id: label, icon: 'info' as const, label, sub: value }));

const facts = (entries: readonly (readonly [string, string | null | undefined])[]): Fact[] => entries.flatMap(([label, value]) => (value ? [{ label, value }] : []));

export async function photoFacts(file: FileEntry): Promise<Fact[]> {
  const exif = await reading(file, (source) => readExif(source));
  return facts([
    [translate('filesGuide.exifCamera'), exif.camera],
    [translate('filesGuide.exifLens'), exif.lens],
    [translate('filesGuide.exifTaken'), exif.takenAt],
    [translate('filesGuide.exifExposure'), [exif.exposure, exif.aperture, exif.iso && `ISO ${exif.iso}`].filter(Boolean).join(' · ')],
    [translate('filesGuide.exifFocal'), exif.focalLength],
    [translate('filesGuide.exifFlash'), exif.flash == null ? null : translate(exif.flash ? 'common.on' : 'common.off')],
    [translate('filesGuide.exifSize'), exif.width && exif.height ? `${exif.width} × ${exif.height}` : null],
    [translate('filesGuide.exifPlace'), exif.latitude != null && exif.longitude != null ? `${exif.latitude.toFixed(5)}, ${exif.longitude.toFixed(5)}` : null],
    [translate('filesGuide.exifSoftware'), exif.software],
  ]);
}

const androidLine = (api: number | null) => {
  const version = androidVersionOf(api);
  return api == null ? null : version ? `Android ${version} (API ${api})` : `API ${api}`;
};

export async function appFacts(file: FileEntry): Promise<Fact[]> {
  const app = await reading(file, (source) => readApk(source));
  return facts([
    [translate('filesGuide.apkPackage'), app.packageName],
    [translate('filesGuide.apkVersion'), [app.versionName, app.versionCode != null && `(${app.versionCode})`].filter(Boolean).join(' ')],
    [translate('filesGuide.apkNeeds'), androidLine(app.minSdk)],
    [translate('filesGuide.apkMadeFor'), androidLine(app.targetSdk)],
    [translate('filesGuide.apkAsks'), app.permissions.map((permission) => permission.replace(/^.*\./, '').replaceAll('_', ' ').toLowerCase()).join(', ')],
  ]);
}
