import express from 'express';
import { 
  getOrganizations, 
  getOrganizationById, 
  createOrganization, 
  submitVerificationRequest 
} from '../controllers/organizationController.js';
import { protect } from '../middleware/auth.js';
import { validateCategory, sanitizeContent } from '../middleware/validate.js';

const router = express.Router();
router.use(protect);

router.get('/', getOrganizations);
router.get('/:id', getOrganizationById);
router.post('/', sanitizeContent, validateCategory, createOrganization);
router.post('/:id/verification', submitVerificationRequest);

export default router;
