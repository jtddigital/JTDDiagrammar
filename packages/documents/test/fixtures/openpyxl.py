"""Makes openpyxl.xlsx, a workbook written by another program, for the reader tests (URS-WS-054). Run: python3 -I openpyxl.py"""
import datetime, os, openpyxl
from openpyxl.styles import Font
wb = openpyxl.Workbook()
ws = wb.active
ws.title = 'Tasks'
ws.append(['id', 'name', 'duration', 'done', 'start'])
ws.append(['design', 'Design ✓', 10, True, datetime.date(2027, 1, 4)])
ws.append(['build', 'Build & ship', 2.5, False, datetime.date(2027, 2, 28)])
ws['A5'] = 'gap'
ws['E5'] = datetime.datetime(2027, 3, 1, 15, 30)
ws['E5'].number_format = 'dd/mm/yyyy hh:mm'
h = wb.create_sheet('About')
h.sheet_state = 'hidden'
h['A1'] = 'type'; h['B1'] = 'gantt'
wb.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'openpyxl.xlsx'))
