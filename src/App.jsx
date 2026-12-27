import { Component, Suspense, lazy, useEffect, useState } from 'react';
import { api } from './api.js';
import {
  MessageSquarePlus, Search, TrendingUp, Eye, Type, PenLine, ImagePlus, Mic, Upload as UploadIcon,
  Settings as SettingsIcon, ChevronDown, Scissors, ChartLine, Telescope, RectangleHorizontal, ChartColumn,
  House, SquareSplitVertical, CalendarClock, Clapperboard, Music as MusicIcon, CalendarDays, Trophy,
  HardDrive, Menu, X, Radar, Network, Bot, Landmark, Smile, BotMessageSquare, LayoutTemplate,
  FlaskConical, SlidersHorizontal, Radio, MessageSquareText, Flame, Microscope, DollarSign, Rocket, Users,
} from 'lucide-react';
import Home from './pages/Home.jsx';
import Easy, { EASY } from './pages/Easy.jsx';
import Palette from './Palette.jsx';

const Keywords = lazy(() => import('./pages/Keywords.jsx'));
const Coach = lazy(() => import('./pages/Coach.jsx'));
const Titles = lazy(() => import('./pages/Titles.jsx'));
const AiTools = lazy(() => import('./pages/AiTools.jsx'));
const Thumbnails = lazy(() => import('./pages/Thumbnails.jsx'));
const Outliers = lazy(() => import('./pages/Outliers.jsx'));
const Channel = lazy(() => import('./pages/Channel.jsx'));
const Upload = lazy(() => import('./pages/Upload.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Voices = lazy(() => import('./pages/Voices.jsx'));
const Research = lazy(() => import('./pages/Research.jsx'));
const Optimize = lazy(() => import('./pages/Optimize.jsx'));
const AutoPost = lazy(() => import('./pages/AutoPost.jsx'));
const Automations = lazy(() => import('./pages/AutoPost.jsx').then(m => ({ default: m.Automations })));
const SplitVideos = lazy(() => import('./pages/SplitVideos.jsx'));
const Analytics = lazy(() => import('./pages/Analytics.jsx'));
const Banners = lazy(() => import('./pages/Banners.jsx'));
const Shorts = lazy(() => import('./pages/Shorts.jsx'));
const Studio = lazy(() => import('./pages/Studio.jsx'));
const Music = lazy(() => import('./pages/Music.jsx'));
const Calendar = lazy(() => import('./pages/Calendar.jsx'));
const Results = lazy(() => import('./pages/Results.jsx'));
const Storage = lazy(() => import('./pages/Storage.jsx'));
const Trends = lazy(() => import('./pages/Trends.jsx'));
const NicheMap = lazy(() => import('./pages/NicheMap.jsx'));
const Agents = lazy(() => import('./pages/Agents.jsx'));
const LaunchChannel = lazy(() => import('./pages/LaunchChannel.jsx'));
const Templates = lazy(() => import('./pages/Templates.jsx'));
const MediaLab = lazy(() => import('./pages/MediaLab.jsx'));
const Uniqualize = lazy(() => import('./pages/Uniqualize.jsx'));
const Streamers = lazy(() => import('./pages/Streamers.jsx'));
const ViralFormats = lazy(() => import('./pages/ViralFormats.jsx'));
const Packaging = lazy(() => import('./pages/Packaging.jsx'));
const ScriptLab = lazy(() => import('./pages/ScriptLab.jsx'));
const Niches = lazy(() => import('./pages/Niches.jsx'));
const Accounts = lazy(() => import('./pages/Accounts.jsx'));
const City = lazy(() => import('./pages/City.jsx'));

// [id, label, component, icon, group, hideTitle?]
// Organized into 5 crisp Mission Control pillars + collapsible Asset Kit.
const PAGES = [
  ['home', 'Command Center', Home, House, '', true],
  ['coach', 'AI Coach', Coach, MessageSquarePlus, '', true],
  ['easy', 'Easy Mode', Easy, Smile, ''],

  // Pillar 1: Intelligence (Discover, Outliers, RPM & Spy)
  ['research', 'Research Hub', Research, Telescope, 'Intelligence'],
  ['outliers', 'Outliers', Outliers, TrendingUp, 'Intelligence'],
  ['niches', 'Niche RPM Finder', Niches, DollarSign, 'Intelligence'],
  ['channel', 'Channel Analyzer', Channel, Eye, 'Intelligence'],
  ['trends', 'Trend Radar', Trends, Radar, 'Intelligence'],
  ['keywords', 'Keywords', Keywords, Search, 'Intelligence'],

  // Pillar 2: Packaging & Scripts (Win the Click & Retention)
  ['packaging', 'Packaging Lab', Packaging, Flame, 'Packaging & Scripts'],
  ['scriptlab', 'Script Coach', ScriptLab, Microscope, 'Packaging & Scripts'],
  ['optimize', 'Optimize Studio', Optimize, ChartLine, 'Packaging & Scripts'],
  ['thumbnails', 'Thumbnails', Thumbnails, ImagePlus, 'Packaging & Scripts'],
  ['titles', 'Title Scorer', Titles, Type, 'Packaging & Scripts'],
  ['ai-tools', 'AI Writer', AiTools, PenLine, 'Packaging & Scripts'],

  // Pillar 3: Production (Create, Clip & Repurpose)
  ['studio', 'AI Video Studio', Studio, Clapperboard, 'Production'],
  ['shorts', 'Shorts Maker', Shorts, Scissors, 'Production'],
  ['uniqualize', 'Uniqualize Studio', Uniqualize, SlidersHorizontal, 'Production'],
  ['formats', 'Viral Formats', ViralFormats, MessageSquareText, 'Production'],
  ['templates', 'Templates', Templates, LayoutTemplate, 'Production'],
  ['upload', 'Post Video', Upload, UploadIcon, 'Production'],

  // Pillar 4: Autopilot (Scale, Streamers & Agents)
  ['launch', 'Launch Channel', LaunchChannel, Rocket, 'Autopilot'],
  ['automations', 'Automations', Automations, Bot, 'Autopilot'],
  ['streamers', 'Live Streamers', Streamers, Radio, 'Autopilot'],
  ['agents', 'AI Agents', Agents, BotMessageSquare, 'Autopilot'],
  ['calendar', 'Calendar', Calendar, CalendarDays, 'Autopilot'],
  ['autopost', 'Posts', AutoPost, CalendarClock, 'Autopilot'],
  ['accounts', 'TikTok Accounts', Accounts, Users, 'Autopilot'],
  ['city', 'AI City', City, Landmark, 'Autopilot'],

  // Pillar 5: Performance (Track & Compound)
  ['results', 'Results', Results, Trophy, 'Performance'],
  ['analytics', 'Analytics', Analytics, ChartColumn, 'Performance'],
  ['map', 'Niche Map', NicheMap, Network, 'Performance'],

  // Collapsible Asset Kit
  ['banners', 'Banners', Banners, RectangleHorizontal, 'Asset Kit'],
  ['split', 'Split & Satisfying', SplitVideos, SquareSplitVertical, 'Asset Kit'],
  ['music', 'Music', Music, MusicIcon, 'Asset Kit'],
  ['voices', 'Voice Cloning', Voices, Mic, 'Asset Kit'],
  ['media', 'Media Lab', MediaLab, FlaskConical, 'Asset Kit'],
  ['storage', 'Storage', Storage, HardDrive, 'Asset Kit'],

  ['settings', 'Settings', Settings, SettingsIcon, 'bottom'],
];
const GROUPS = ['', 'Intelligence', 'Packaging & Scripts', 'Production', 'Autopilot', 'Performance'];

// The bottom menu on phones.
const TABS = [['home', 'Home', House], ['packaging', 'Packaging', Flame], ['studio', 'Create', Clapperboard], ['results', 'Results', Trophy]];

class Guard extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() { return this.state.error ? <p className="error" role="alert">This page hit a problem: {this.state.error.message} <button type="button" className="secondary small" onClick={() => location.reload()}>Reload</button></p> : this.props.children; }
}

const readRoute = () => {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { page: PAGES.some(([id]) => id === path) ? path : localStorage.getItem(EASY) === '1' ? 'easy' : 'home', params: new URLSearchParams(query) };
};

export default function App() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [route.page]);

  const [accounts, setAccounts] = useState({ list: [], id: null });
  useEffect(() => {
    const load = () => api('/api/settings').then((s) => setAccounts({ list: s.youtubeAccounts, id: s.youtubeChannel?.id }), () => {});
    load();
    addEventListener('accounts', load);
    return () => removeEventListener('accounts', load);
  }, []);
  const [switching, setSwitching] = useState(false);
  async function switchTo(id) {
    if (switching || accounts.id === id) return;
    if (route.page === 'optimize' && !confirm('Unsaved changes on this page will be lost. Switch channel?')) return;
    setSwitching(true);
    try { await api('/api/youtube/active', { body: { id } }); } catch (e) { alert(e.message); return; }
    finally { setSwitching(false); }
    if (route.page === 'optimize') location.hash = '#/optimize';
    setAccounts((a) => ({ ...a, id }));
  }
  const [, title, Page, , , hideTitle] = PAGES.find(([id]) => id === route.page);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [route.page]);

  const link = ([id, label, , Icon]) => (
    <a key={id} href={`#/${id}`} aria-current={route.page === id ? 'page' : undefined}>
      <Icon size={17} aria-hidden="true" />{label}
    </a>
  );

  return (
    <div className={`layout ${menu ? 'menu-open' : ''}`}>
      <Palette pages={PAGES} />
      <header className="topbar">
        <a className="brand" href="#/home"><img className="logo" src="/logo.svg" alt="" width="30" height="30" />Vexel <span className="brand-ver">OS</span></a>
        <button className="icon-btn" aria-label="Search" onClick={() => dispatchEvent(new Event('palette'))}><Search size={20} aria-hidden="true" /></button>
      </header>
      <nav id="menu" aria-label="Main">
        <a className="brand" href="#/home"><img className="logo" src="/logo.svg" alt="" width="30" height="30" />Vexel <span className="brand-ver">OS</span></a>
        <button className="search-open" onClick={() => dispatchEvent(new Event('palette'))}><Search size={16} aria-hidden="true" /> Search <kbd>Ctrl K</kbd></button>
        {accounts.list.length > 1 && (
          <label className="account-pick"><span className="sr-only">YouTube channel</span>
            <select disabled={switching} aria-busy={switching} value={accounts.id} onChange={(e) => switchTo(e.target.value)}>{accounts.list.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
          </label>
        )}
        {GROUPS.map((g) => [g && <div key={g} className="nav-group">{g}</div>, ...PAGES.filter((p) => p[4] === g).map(link)])}
        <details className="nav-fold" open={PAGES.some((p) => p[4] === 'Asset Kit' && p[0] === route.page)}>
          <summary className="nav-group">Asset Kit <ChevronDown size={14} aria-hidden="true" /></summary>
          {PAGES.filter((p) => p[4] === 'Asset Kit').map(link)}
        </details>
        <div className="nav-bottom">{PAGES.filter((p) => p[4] === 'bottom').map(link)}</div>
      </nav>
      <main key={route.page} className="page">
        {hideTitle ? <h1 className="sr-only">{title}</h1> : <h1>{title}</h1>}
        <Guard key={route.page + route.params + (['home', 'optimize', 'analytics', 'research', 'channel'].includes(route.page) ? accounts.id : '')}>
          <Suspense fallback={<p role="status" className="muted">Loading {title}…</p>}>
            <Page params={route.params} />
          </Suspense>
        </Guard>
      </main>
      <div className="tabbar" role="navigation" aria-label="Quick">
        {TABS.map(([id, label, Icon]) => <a key={id} href={`#/${id}`} aria-current={route.page === id && !menu ? 'page' : undefined}><Icon size={21} aria-hidden="true" />{label}</a>)}
        <button className="icon-btn" aria-expanded={menu} aria-controls="menu" onClick={() => setMenu(!menu)}>{menu ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}{menu ? 'Close' : 'More'}</button>
      </div>
    </div>
  );
}
