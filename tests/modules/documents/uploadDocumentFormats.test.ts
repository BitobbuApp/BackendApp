import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    UploadDocumentUseCase,
    IMAGE_MIME_TYPES,
    DOCUMENT_AND_IMAGE_MIME_TYPES,
} from '../../../src/modules/documents/application/UploadDocumentUseCase';
import { ApplicationError } from '../../../src/shared/domain/error';

// Minimal valid magic-bytes headers recognized by `file-type`
const PNG_HEADER = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_HEADER = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const PDF_HEADER = Buffer.from('%PDF-1.4\n%test\n', 'utf8');

function createUseCase() {
    const uploaded: Array<{ fileKey: string; mimeType: string }> = [];
    const storageMock: any = {
        uploadFile: async (_buffer: Buffer, fileKey: string, mimeType: string) => {
            uploaded.push({ fileKey, mimeType });
        },
    };
    return { useCase: new UploadDocumentUseCase(storageMock), uploaded };
}

describe('UploadDocumentUseCase — allowed format validation', () => {
    test('IMAGE_MIME_TYPES accepts JPG/JPEG, PNG, and WEBP, and rejects PDF', async () => {
        const { useCase, uploaded } = createUseCase();
        const allowed = Array.from(IMAGE_MIME_TYPES);

        for (const [buf, expectedMime] of [
            [JPEG_HEADER, 'image/jpeg'],
            [PNG_HEADER, 'image/png'],
            [WEBP_HEADER, 'image/webp'],
        ] as const) {
            const res = await useCase.execute({
                tenantId: 'tenant-1',
                buffer: buf,
                allowedMimeTypes: allowed,
            });
            assert.equal(res.mimeType, expectedMime);
        }
        assert.equal(uploaded.length, 3);

        await assert.rejects(
            useCase.execute({
                tenantId: 'tenant-1',
                buffer: PDF_HEADER,
                allowedMimeTypes: allowed,
            }),
            (err: any) => {
                assert.ok(err instanceof ApplicationError);
                assert.equal(err.statusCode, 400);
                assert.match(err.message, /JPG\/JPEG, PNG, WEBP/);
                return true;
            }
        );
    });

    test('DOCUMENT_AND_IMAGE_MIME_TYPES (RFQ) accepts PDF, JPG/JPEG, PNG, and WEBP', async () => {
        const { useCase } = createUseCase();
        const allowed = Array.from(DOCUMENT_AND_IMAGE_MIME_TYPES);

        const pdfRes = await useCase.execute({
            tenantId: 'tenant-1',
            buffer: PDF_HEADER,
            allowedMimeTypes: allowed,
        });
        assert.equal(pdfRes.mimeType, 'application/pdf');

        const webpRes = await useCase.execute({
            tenantId: 'tenant-1',
            buffer: WEBP_HEADER,
            allowedMimeTypes: allowed,
        });
        assert.equal(webpRes.mimeType, 'image/webp');
    });
});

