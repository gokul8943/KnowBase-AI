import { Router } from 'express';
import { organizationController } from './organization.controller';
import { workspaceController } from '../workspaces/workspace.controller';
import { validate } from '../../middleware/validate';
import { authMiddleware } from '../../middleware/auth';
import { requireOrganizationMember } from './organization.middleware';
import { createOrganizationSchema, updateOrganizationSchema, organizationIdParamSchema, getOrganizationDetailsSchema } from './organization.validation';
import { createWorkspaceSchema } from '../workspaces/workspace.validation';

const router = Router();

router.use(authMiddleware);

router.post('/', validate(createOrganizationSchema), organizationController.create);
router.get('/', organizationController.list);
router.get('/:organizationId', validate(getOrganizationDetailsSchema), organizationController.getDetails);
router.patch('/:organizationId', validate(updateOrganizationSchema), organizationController.update);
router.delete('/:organizationId', validate(organizationIdParamSchema), organizationController.delete);

router.get('/:organizationId/workspaces', validate(organizationIdParamSchema), requireOrganizationMember, workspaceController.list);
router.post('/:organizationId/workspaces', validate(createWorkspaceSchema), requireOrganizationMember, workspaceController.create);

export { router as organizationRoutes };