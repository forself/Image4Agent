import JSZip from 'jszip/dist/jszip.min.js';
import {createImageDocs} from '../vendor/image-docs/index.js';

export const docs=createImageDocs({zip:JSZip,accelerator:'vision/ocr-accelerator.js'});
