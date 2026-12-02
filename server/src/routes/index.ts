import { Router } from 'express';
import { authRoutes } from '../modules/auth/auth.routes';
import { organizationRoutes } from '../modules/organizations/organization.routes';
import { workspaceRoutes } from '../modules/workspaces/workspace.routes';
import { invitationRoutes } from '../modules/invitations/invitation.routes';
import { memberRoutes } from '../modules/members/member.routes';
import { documentRoutes } from '../modules/documents/routes/document.routes';
import { documentProcessingRoutes } from '../modules/document-processing/document-processing.routes';
import { chunkingRoutes } from '../modules/chunking/chunking.routes';
import { embeddingsRoutes } from '../modules/embeddings/embeddings.routes';
import { vectorStoreRoutes } from '../modules/vector-store/vector-store.routes';
import { healthRoutes } from './health.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/organizations', organizationRoutes);
router.use('/workspaces', workspaceRoutes);
router.use('/invitations', invitationRoutes);
router.use('/members', memberRoutes);
router.use('/documents', documentProcessingRoutes);
router.use('/documents', chunkingRoutes);
router.use('/documents', documentRoutes);
router.use('/embeddings', embeddingsRoutes);
router.use('/vector-store', vectorStoreRoutes);
router.use('/health', healthRoutes);

export { router as apiRoutes };
