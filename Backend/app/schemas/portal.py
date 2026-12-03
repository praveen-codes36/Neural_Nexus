from datetime import date, time

from pydantic import BaseModel


class PortalStudentProfile(BaseModel):
    id: int
    roll_number: str
    full_name: str
    email: str
    department_id: int
    semester_id: int
    is_pwd: bool
    requires_ground_floor: bool
    requires_sick_room: bool


class PortalExamEntry(BaseModel):
    course_code: str
    course_title: str
    exam_date: date
    slot_code: str
    start_time: time
    end_time: time
    room_code: str
    building: str
    floor: int
    seat_row: int
    seat_col: int


class PortalStudentTimetable(BaseModel):
    student: PortalStudentProfile
    schedule_version_id: int | None
    exams: list[PortalExamEntry]


class PortalResourceProfile(BaseModel):
    id: int
    code: str
    full_name: str
    email: str
    department_id: int
    designation: str | None = None


class PortalDutyEntry(BaseModel):
    assignment_id: int
    exam_date: date
    slot_code: str
    start_time: time
    end_time: time
    room_id: int | None
    room_code: str | None
    building: str | None
    floor: int | None
    is_reserve: bool = False


class PortalDutyRoster(BaseModel):
    profile: PortalResourceProfile
    duties: list[PortalDutyEntry]


class PortalOccupiedSeat(BaseModel):
    seat_row: int
    seat_col: int


class PortalRoomSeating(BaseModel):
    assignment_id: int
    room_id: int
    room_code: str
    exam_date: date
    slot_code: str
    occupied_seats: list[PortalOccupiedSeat]
