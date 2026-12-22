import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from './report-request.interface.js';

/** One section of get_report: reads the cabinet services of the screen and writes its lines. */
export interface ReportSectionReader {
  section: ReportSection;
  read(request: ReportRequest): Promise<string[]>;
}
