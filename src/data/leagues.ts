export interface DirectoryLeague {
  slug: string;
  name: string;
  country: string;
}

export const POPULAR_LEAGUES: DirectoryLeague[] = [
  { slug: 'eng.1', name: 'Premier League', country: 'England' },
  { slug: 'esp.1', name: 'LaLiga', country: 'Spain' },
  { slug: 'ita.1', name: 'Serie A', country: 'Italy' },
  { slug: 'ger.1', name: 'Bundesliga', country: 'Germany' },
  { slug: 'fra.1', name: 'Ligue 1', country: 'France' },
  { slug: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe' },
  { slug: 'uefa.europa', name: 'UEFA Europa League', country: 'Europe' },
  { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal' },
  { slug: 'ned.1', name: 'Eredivisie', country: 'Netherlands' },
  { slug: 'ksa.1', name: 'Saudi Pro League', country: 'Saudi Arabia' },
];

export const ALL_COUNTRY_LEAGUES: DirectoryLeague[] = [
  { slug: 'eng.1', name: 'Premier League', country: 'England' },
  { slug: 'eng.2', name: 'EFL Championship', country: 'England' },
  { slug: 'eng.3', name: 'League One', country: 'England' },
  { slug: 'eng.4', name: 'League Two', country: 'England' },
  { slug: 'eng.fa', name: 'FA Cup', country: 'England' },
  { slug: 'eng.league_cup', name: 'EFL Cup', country: 'England' },
  { slug: 'esp.1', name: 'LaLiga', country: 'Spain' },
  { slug: 'esp.2', name: 'LaLiga 2', country: 'Spain' },
  { slug: 'esp.copa_del_rey', name: 'Copa del Rey', country: 'Spain' },
  { slug: 'ita.1', name: 'Serie A', country: 'Italy' },
  { slug: 'ita.coppa_italia', name: 'Coppa Italia', country: 'Italy' },
  { slug: 'ita.super_cup', name: 'Supercoppa Italiana', country: 'Italy' },
  { slug: 'ger.1', name: 'Bundesliga', country: 'Germany' },
  { slug: 'ger.2', name: '2. Bundesliga', country: 'Germany' },
  { slug: 'ger.dfb_pokal', name: 'DFB-Pokal', country: 'Germany' },
  { slug: 'fra.1', name: 'Ligue 1', country: 'France' },
  { slug: 'fra.coupe_de_france', name: 'Coupe de France', country: 'France' },
  { slug: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe' },
  { slug: 'uefa.europa', name: 'UEFA Europa League', country: 'Europe' },
  { slug: 'uefa.europa.conf', name: 'UEFA Conference League', country: 'Europe' },
  { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal' },
  { slug: 'ned.1', name: 'Eredivisie', country: 'Netherlands' },
  { slug: 'sco.1', name: 'Scottish Premiership', country: 'Scotland' },
  { slug: 'bel.1', name: 'Belgian Pro League', country: 'Belgium' },
  { slug: 'tur.1', name: 'Süper Lig', country: 'Turkey' },
  { slug: 'ksa.1', name: 'Saudi Pro League', country: 'Saudi Arabia' },
  { slug: 'usa.1', name: 'MLS', country: 'USA' },
  { slug: 'mex.1', name: 'Liga MX', country: 'Mexico' },
  { slug: 'bra.1', name: 'Brasileirão', country: 'Brazil' },
  { slug: 'arg.1', name: 'Liga Profesional', country: 'Argentina' },
  { slug: 'ind.1', name: 'Indian Super League', country: 'India' },
  { slug: 'rsa.1', name: 'South African Premiership', country: 'South Africa' },
];
