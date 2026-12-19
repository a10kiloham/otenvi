import { ICONS, type IconName } from './icons.gen';

/**
 * One line icon, drawn in the colour of the text around it. The set is Ionicons' outlines, the same
 * one the phone app uses, so a box is the same picture in both.
 */
export function Icon({ name, size = 16, className, title }: { name: IconName; size?: number; className?: string; title?: string }) {
  return (
    <svg className={`icon ${className ?? ''}`} width={size} height={size} viewBox="0 0 512 512" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}
      dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
  );
}

/** The icon for each kind of container: the phone app's list (`apps/mobile/src/lib/theme.ts`), plus the kinds only the web knew. */
const KIND_ICON: Record<string, IconName> = {
  building: 'business-outline', workspace: 'construct-outline', vehicle: 'car-outline', room: 'home-outline',
  shelf: 'reorder-four-outline', rack: 'grid-outline', cabinet: 'file-tray-stacked-outline', drawer: 'albums-outline',
  crate: 'cube-outline', box: 'cube-outline', bin: 'archive-outline', bag: 'bag-handle-outline', tray: 'tablet-landscape-outline',
  compartment: 'apps-outline', organiser: 'apps-outline', reel: 'disc-outline', binder: 'book-outline', envelope: 'mail-outline', toolbox: 'briefcase-outline',
};

export const kindIconName = (kind: string | null | undefined): IconName => (kind && KIND_ICON[kind]) || 'cube-outline';

export function KindIcon({ kind, size = 16 }: { kind: string | null | undefined; size?: number }) {
  return <Icon name={kindIconName(kind)} size={size} className="kind" />;
}
