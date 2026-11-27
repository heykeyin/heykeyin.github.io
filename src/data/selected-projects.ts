import projectData from './projects.json';
import { buildingBlocksProject } from './buildingblocks';
const { projects } = projectData;

export const workProjects = buildingBlocksProject
  ? [...projects.slice(0, 2), buildingBlocksProject, ...projects.slice(2)]
  : projects;
export const selectedProjects = workProjects.filter((project) => project.cover);
