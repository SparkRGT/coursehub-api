export const ENROLLMENT_CREATED = 'enrollment.created';

/**
 * El canal solo transporta avisos: no reemplaza la lectura REST ni el
 * almacenamiento. Un cliente que se pierde un mensaje vuelve a consultar
 * `GET /v1/enrollments`, que sigue siendo la fuente de verdad.
 */
export type EnrollmentCreatedEvent = {
  type: typeof ENROLLMENT_CREATED;
  data: {
    enrollmentId: number;
    studentId: number;
    studentName: string;
    courseId: number;
    courseTitle: string;
    occurredAt: string;
  };
};

export type CourseHubEvent = EnrollmentCreatedEvent;
