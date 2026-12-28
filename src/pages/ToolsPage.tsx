import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Music2,
  Youtube,
  Instagram,
  Ghost,
  Music,
  Video,
  Facebook,
  ArrowRight,
  Link2,
  Wrench,
} from 'lucide-react';

// One page for every tool the site offers. The download cards keep the exact
// wording of the old downloads hub; adding a tool means adding a card here.
interface Tool {
  id: string;
  name: string;
  description: string;
  icon: React.ElementType;
  path?: string;
  gradient: string;
  glow: string;
  available: boolean;
  badge?: string;
  cta?: string;
}

interface Group {
  id: string;
  title: string;
  tools: Tool[];
}

const groups: Group[] = [
  {
    id: 'downloads',
    title: 'Downloads',
    tools: [
      {
        id: 'spotify',
        name: 'Spotify',
        description: 'ابحث عن أي أغنية وحمّلها بجودة عالية مباشرة من Spotify.',
        icon: Music2,
        path: '/spotify-search',
        gradient: 'from-emerald-500 to-green-700',
        glow: 'shadow-emerald-500/40',
        available: true,
        badge: 'متاح الآن',
        cta: 'ابدأ التحميل الآن',
      },
      {
        id: 'facebook',
        name: 'Facebook',
        description: 'حمّل فيديوهات فيسبوك والريلز بجودة عالية وبدون إعلانات.',
        icon: Facebook,
        path: '/downloads/facebook',
        gradient: 'from-blue-500 to-blue-700',
        glow: 'shadow-blue-500/40',
        available: true,
        badge: 'متاح الآن',
        cta: 'ابدأ التحميل الآن',
      },
      {
        id: 'instagram',
        name: 'Instagram',
        description: 'تحميل ريلز وفيديوهات إنستغرام بضغطة واحدة.',
        icon: Instagram,
        path: '/downloads/instagram',
        gradient: 'from-purple-500 via-pink-500 to-orange-500',
        glow: 'shadow-pink-500/40',
        available: true,
        badge: 'متاح الآن',
        cta: 'ابدأ التحميل الآن',
      },
      {
        id: 'tiktok',
        name: 'TikTok',
        description: 'حمّل فيديوهات تيك توك بدون علامة مائية وبسرعة فائقة.',
        icon: Music,
        path: '/downloads/tiktok',
        gradient: 'from-pink-500 via-fuchsia-500 to-cyan-500',
        glow: 'shadow-pink-500/40',
        available: true,
        badge: 'متاح الآن',
        cta: 'ابدأ التحميل الآن',
      },
      {
        id: 'youtube',
        name: 'YouTube',
        description: 'تحميل الفيديوهات والمقاطع الصوتية من يوتيوب بجودات متعددة.',
        icon: Youtube,
        gradient: 'from-red-500 to-rose-700',
        glow: 'shadow-red-500/40',
        available: false,
        badge: 'قريباً',
      },
      {
        id: 'snapchat',
        name: 'Snapchat',
        description: 'احفظ سنابات وقصص سناب شات بضغطة واحدة.',
        icon: Ghost,
        gradient: 'from-yellow-400 to-amber-500',
        glow: 'shadow-yellow-500/40',
        available: false,
        badge: 'قريباً',
      },
      {
        id: 'twitter',
        name: 'Twitter / X',
        description: 'تحميل الفيديوهات والصور من منصة X بأعلى جودة متوفرة.',
        icon: Video,
        gradient: 'from-slate-700 to-slate-900',
        glow: 'shadow-slate-500/40',
        available: false,
        badge: 'قريباً',
      },
    ],
  },
  {
    id: 'images',
    title: 'Images',
    tools: [
      {
        id: 'image-to-link',
        name: 'Image → Link',
        description: 'Upload an image or file and get a public link back from envs.sh (max 4 MB). Links last 30 days to a year.',
        icon: Link2,
        path: '/image-to-link',
        gradient: 'from-blue-500 to-cyan-600',
        glow: 'shadow-blue-500/40',
        available: true,
        badge: 'متاح الآن',
        cta: 'Open',
      },
    ],
  },
];

function ToolCard({ tool, index }: { tool: Tool; index: number }) {
  const Icon = tool.icon;
  const card = (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: index * 0.08 }}
      whileHover={tool.available ? { y: -6, scale: 1.02 } : {}}
      className={`group relative h-full bg-gray-900/50 backdrop-blur-md border border-gray-700/50 rounded-3xl p-6 overflow-hidden transition-all duration-300 ${
        tool.available
          ? `cursor-pointer hover:border-transparent hover:shadow-2xl ${tool.glow}`
          : 'opacity-70 cursor-not-allowed'
      }`}
    >
      {tool.available && (
        <div className={`absolute inset-0 bg-gradient-to-br ${tool.gradient} opacity-0 group-hover:opacity-10 transition-opacity duration-500`} />
      )}

      {tool.badge && (
        <div
          className={`absolute top-4 left-4 px-3 py-1 rounded-full text-xs font-semibold backdrop-blur-sm ${
            tool.available
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              : 'bg-gray-700/60 text-gray-300 border border-gray-600/50'
          }`}
        >
          {tool.badge}
        </div>
      )}

      <div
        className={`inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br ${tool.gradient} mb-5 shadow-lg ${
          tool.available ? 'group-hover:scale-110 group-hover:rotate-3' : ''
        } transition-transform duration-300`}
      >
        <Icon className="h-7 w-7 text-white" />
      </div>

      <h3 className="text-2xl font-bold text-white mb-2">{tool.name}</h3>
      <p dir="auto" className="text-gray-400 text-sm leading-relaxed mb-6 min-h-[3rem] text-right">{tool.description}</p>

      <div className={`flex items-center gap-2 text-sm font-semibold ${tool.available ? 'text-white group-hover:gap-3 transition-all' : 'text-gray-500'}`}>
        {tool.available ? (
          <>
            <span>{tool.cta}</span>
            <ArrowRight className="h-4 w-4 rotate-180 group-hover:-translate-x-1 transition-transform" />
          </>
        ) : (
          <>
            <Wrench className="h-4 w-4" />
            <span>سيتم إضافتها قريباً</span>
          </>
        )}
      </div>
    </motion.div>
  );

  return tool.available && tool.path ? (
    <Link key={tool.id} to={tool.path} className="block h-full" data-tool={tool.id}>
      {card}
    </Link>
  ) : (
    <div key={tool.id} className="h-full" data-tool={tool.id}>
      {card}
    </div>
  );
}

export function ToolsPage() {
  return (
    <div className="min-h-screen relative overflow-hidden" dir="rtl" data-page="tools">
      {/* One continuous glow and grid for the whole page, the same layer Home
          and the APIs page use, so no section can draw an edge. */}
      <div className="page-aurora" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="page-grid" aria-hidden="true" />

      <div className="container mx-auto px-4 py-16 md:py-24 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-center mb-14 max-w-3xl mx-auto"
        >
          <h1 className="text-4xl md:text-6xl font-bold text-white leading-tight">Tools</h1>
        </motion.div>

        {groups.map((group) => (
          <section key={group.id} className="mb-14" data-group={group.id}>
            <div className="flex items-center gap-3 mb-6 max-w-6xl mx-auto">
              <span className="w-1.5 h-7 bg-blue-500 rounded-full" />
              <h2 className="text-2xl font-bold text-white">{group.title}</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
              {group.tools.map((tool, index) => (
                <ToolCard key={tool.id} tool={tool} index={index} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export default ToolsPage;
