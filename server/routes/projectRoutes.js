import express from 'express';
import { 
  getProjects, 
  getProjectById, 
  createProject, 
  requestJoinProject, 
  handleJoinRequest 
} from '../controllers/projectController.js';
import { protect, optionalAuth } from '../middleware/auth.js';
import { validateCategory, sanitizeContent } from '../middleware/validate.js';
import { Project } from '../models/Project.js';
import { ProjectFile } from '../workspace/models.js';
import { readFile } from '../workspace/storage.js';

const router = express.Router();

router.get('/:id/showcase/:fileId', async (req,res,next) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project || project.visibility !== 'Public' || !project.publishedAt || ![project.showcase?.report,project.showcase?.presentation].includes(req.params.fileId)) return res.status(404).json({ success:false,message:'Public file not found.' });
    const file = await ProjectFile.findById(req.params.fileId);
    if (!file || String(file.project) !== String(project._id) || !file.versions?.length) return res.status(404).json({ success:false,message:'File not found.' });
    const version = file.versions.at(-1);
    const body = await readFile(version.key);
    res.setHeader('Content-Type',version.mime);
    res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if (Buffer.isBuffer(body)) res.send(body); else body.on('error',error => res.destroy(error)).pipe(res);
  } catch (error) { next(error); }
});

router.get('/', optionalAuth, getProjects);
router.get('/:id', optionalAuth, getProjectById);
router.post('/', protect, sanitizeContent, validateCategory, createProject);
router.post('/:id/join', protect, requestJoinProject);
router.put('/:id/requests/:requestId', protect, handleJoinRequest);

export default router;
