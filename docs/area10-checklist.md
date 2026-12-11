# Checklist hub integration

The Tools > Document checklist card opens /students. Choose a student, then use their document checklist. Requirements stay attached to the student's situation and country pack; the hub does not create a generic checklist or save student data.

Verification: inspect apps/web/src/routes/_authed/tools/index.tsx and its tools.test.tsx regression coverage. The integration was committed with the shared foundation because the hub is shared by all tool layers.

