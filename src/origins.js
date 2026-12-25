// Where each card comes from, so people can choose which sources they see.
// The choice is kept in settings.hiddenSources, so it syncs with the account, and
// new sources added later are on by default.

export const SOURCES = [
  { id: 'wikipedia', label: 'Wikipedia' },
  { id: 'commons', label: 'Wikimedia Commons' },
  { id: 'doj', label: 'Justice Department' },
  { id: 'courtlistener', label: 'CourtListener' },
  { id: 'nasa', label: 'NASA' },
  { id: 'nih', label: 'NIH' },
  { id: 'noaa', label: 'NOAA Ocean Service' },
];

export function sourceOf(card) {
  if (card.kind === 'media') return 'commons';
  if (card.kind === 'news') return card.feed;
  if (card.kind === 'case') return card.source?.startsWith('CourtListener') ? 'courtlistener' : 'doj';
  return 'wikipedia'; // articles and "On this day"
}

export const hiddenSources = (profile) => profile.settings?.hiddenSources ?? [];
