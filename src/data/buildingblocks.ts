import type { ImageMetadata } from 'astro';

const artwork = import.meta.glob<ImageMetadata>(
  '../assets/buildingblocks/*.{png,jpg,jpeg,webp}',
  { eager: true, import: 'default' },
);

function board(name: string, title: string) {
  const image = Object.entries(artwork).find(([path]) => path.split('/').at(-1)?.split('.')[0] === name)?.[1];
  return image && { title, src: image.src, full: image.src, width: image.width, height: image.height };
}

const platformCover = board('buildingblocks-cover', '企业级 AI 平台 · BuildingBlocks');
const platformDesign = board('buildingblocks-design', 'BuildingBlocks 完整官网设计');
const workspaceCover = board('aurevia-cover', '企业 AI 工作空间 · Aurevia AI Workspace');
const workspaceDesign = board('aurevia-design', 'Aurevia 完整产品介绍页设计');

export const buildingBlocksCase = {
  slug: 'buildingblocks',
  title: '企业级 AI 平台与工作空间设计',
  subtitle: 'BuildingBlocks · Enterprise AI Platform',
  description: '围绕企业 AI 平台与日常工作场景，构建从平台能力、治理体系到智能工作空间的产品体验。通过梳理品牌定位、产品架构与核心业务内容，优化官网信息层级与视觉表达，帮助企业用户更直观地理解平台价值与产品能力。',
  tags: ['B端产品', '企业AI', 'SaaS', 'Web设计'],
  introduction: [
    '本项目围绕企业 AI 平台及日常办公场景展开，涵盖 BuildingBlocks 企业品牌官网与 Aurevia AI 工作空间产品介绍页两个设计方向。',
    'BuildingBlocks 聚焦企业 AI 平台能力、治理体系与业务应用，Aurevia 则面向日常工作场景，整合多模型对话、智能体与任务应用能力。',
    '通过统一品牌视觉语言与信息架构，建立从企业平台能力到具体产品应用的清晰表达，提升整体内容的可读性、产品辨识度与浏览体验。',
  ],
  goals: [
    '品牌表达：建立专业、现代、可信赖的企业 AI 品牌形象。',
    '信息架构：梳理平台能力、产品功能及应用场景，建立清晰的内容层级。',
    '产品展示：将复杂的 AI 技术能力转化为直观、易理解的产品信息。',
    '体验优化：优化页面布局、内容组织与浏览路径，降低用户理解成本。',
  ],
  scope: '企业官网、AI 产品介绍页',
  role: '个人独立负责项目整体规划、内容策略、信息架构、文案规划、交互设计及 UI 视觉设计。',
};

export const buildingBlocksDesigns = platformCover && platformDesign && workspaceCover && workspaceDesign
  ? [
      { title: 'BuildingBlocks｜企业级 AI 平台', images: [platformCover, platformDesign] },
      { title: 'Aurevia｜企业 AI 工作空间', images: [workspaceCover, workspaceDesign] },
    ]
  : undefined;

export const buildingBlocksProject = platformCover && buildingBlocksDesigns && {
  ...buildingBlocksCase,
  cover: platformCover.src,
  images: buildingBlocksDesigns.flatMap(({ images }) => images),
  year: '2026',
  type: '企业 AI',
  platform: 'Web 设计',
};
