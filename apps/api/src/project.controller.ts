import { Controller, Get } from '@nestjs/common';
import { project } from './common/project.js';

/** For the line at the bottom of every screen; only for people signed in, as the version is nobody else's business. */
@Controller('project')
export class ProjectController {
  @Get()
  project() {
    return project;
  }
}
