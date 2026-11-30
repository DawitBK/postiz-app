import {
  ValidationArguments,
  ValidatorConstraintInterface,
  ValidatorConstraint,
} from 'class-validator';

// The endings a file attached to a post may have. Our additions (2026-12-01): phone video (.mov, .webm), audio files and documents, the same
// types the upload accepts (custom.upload.validation.ts): a file the engine stored must be attachable. Which NETWORK takes which is that
// network's own rule (DCC checks it first; each provider refuses what it cannot send).
export const ALLOWED_POST_FILE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.mp4',
  '.mov',
  '.webm',
  '.mp3',
  '.m4a',
  '.wav',
  '.ogg',
  '.flac',
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
];

@ValidatorConstraint({ name: 'checkValidExtension', async: false })
export class ValidUrlExtension implements ValidatorConstraintInterface {
  validate(text: string, args: ValidationArguments) {
    const name = text?.split?.('?')?.[0]?.toLowerCase();
    return (
      !!name && ALLOWED_POST_FILE_EXTENSIONS.some((ext) => name.endsWith(ext))
    );
  }

  defaultMessage(args: ValidationArguments) {
    // here you can provide default error message if validation failed
    return (
      'File must have a valid extension: ' +
      ALLOWED_POST_FILE_EXTENSIONS.join(', ')
    );
  }
}

// also used for media urls that don't come through a DTO, like pictures in a post body
export const isAllowedUploadPath = (text: string) => {
  if (!process.env.RESTRICT_UPLOAD_DOMAINS) {
    return true;
  }

  return (
    (text || 'invalid url').indexOf(process.env.RESTRICT_UPLOAD_DOMAINS) > -1
  );
};

@ValidatorConstraint({ name: 'checkValidPath', async: false })
export class ValidUrlPath implements ValidatorConstraintInterface {
  validate(text: string, args: ValidationArguments) {
    return isAllowedUploadPath(text);
  }

  defaultMessage(args: ValidationArguments) {
    // here you can provide default error message if validation failed
    return (
      'URL must contain the domain: ' + process.env.RESTRICT_UPLOAD_DOMAINS + ' Make sure you first use the upload API route.'
    );
  }
}
