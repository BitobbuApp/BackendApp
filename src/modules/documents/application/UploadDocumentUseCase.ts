import Joi from 'joi';
import { UseCase } from '../../../shared/application/useCase';
import { StorageService } from '../../../shared/domain/storage/StorageService';
import { ApplicationError } from '../../../shared/domain/error';
import { randomUUID } from 'crypto';
import { fromBuffer } from 'file-type';

export const IMAGE_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
]);

export const DOCUMENT_AND_IMAGE_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
]);

const MIME_LABELS: Record<string, string> = {
    'application/pdf': 'PDF',
    'image/jpeg': 'JPG/JPEG',
    'image/png': 'PNG',
    'image/webp': 'WEBP',
};

interface UploadDocumentInput {
    tenantId: string;
    buffer: Buffer;
    allowedMimeTypes?: string[];
}

interface UploadDocumentOutput {
    fileKey: string;
    mimeType: string;
    extension: string;
}

export class UploadDocumentUseCase extends UseCase<UploadDocumentInput, UploadDocumentOutput> {
    constructor(private readonly storageService: StorageService) {
        super();
    }

    protected inputSchema = Joi.object({
        tenantId: Joi.string().required(),
        buffer: Joi.any().required(), // Validated manually inside
        allowedMimeTypes: Joi.array().items(Joi.string()).optional(),
    });

    protected outputSchema = Joi.object({
        fileKey: Joi.string().required(),
        mimeType: Joi.string().required(),
        extension: Joi.string().required(),
    });

    protected async implementation(data: UploadDocumentInput): Promise<UploadDocumentOutput> {
        const { tenantId, buffer, allowedMimeTypes } = data;

        if (!Buffer.isBuffer(buffer)) {
            throw new ApplicationError(400, 'Invalid file buffer provided', 'VALIDATION_ERROR', 'VALIDATION');
        }

        const allowed = allowedMimeTypes?.length
            ? new Set(allowedMimeTypes)
            : DOCUMENT_AND_IMAGE_MIME_TYPES;

        // Validate the file magic numbers securely
        const fileTypeResult = await fromBuffer(buffer);

        if (!fileTypeResult || !allowed.has(fileTypeResult.mime)) {
            const labels = Array.from(allowed).map((mime) => MIME_LABELS[mime] || mime).join(', ');
            throw new ApplicationError(
                400,
                `Formato de archivo no permitido. Formatos permitidos: ${labels}.`,
                'VALIDATION_ERROR',
                'VALIDATION'
            );
        }

        // Generate secure path: tenants/{tenantId}/documents/{uuid}.{verifiedExtension}
        const uuid = randomUUID();
        const verifiedExtension = fileTypeResult.ext;
        const fileKey = `tenants/${tenantId}/documents/${uuid}.${verifiedExtension}`;

        await this.storageService.uploadFile(buffer, fileKey, fileTypeResult.mime);

        return {
            fileKey,
            mimeType: fileTypeResult.mime,
            extension: verifiedExtension,
        };
    }
}
