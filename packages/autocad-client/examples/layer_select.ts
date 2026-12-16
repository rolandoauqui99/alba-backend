import { AutoCad, APoint } from "@app-alba/autocad-client";

interface Values {
  width: number;
  height: number;
}

const cad = new AutoCad();

try {
  await cad.connect();

  const session = await cad.currentDocument();

  const palette = session.ui.createPalette<Values>({
    title: "Prueba de inserción",
    dock: "floating",
    width: 380,
    height: 400,
    tabs: [{
      title: "Rectángulo",
      controls: [
        {
          type: "number",
          id: "width",
          label: "Ancho",
          value: 3,
          min: 0.01,
          decimals: 3,
        },
        {
          type: "number",
          id: "height",
          label: "Altura",
          value: 2,
          min: 0.01,
          decimals: 3,
        },
        {
          type: "button",
          id: "insert",
          text: "Elegir punto e insertar",
        },
        {
          type: "label",
          id: "status",
          text: "Dimensiones en unidades del dibujo.",
        },
        {
          type: "button",
          id: "close",
          text: "Cerrar",
          action: "cancel",
        },
      ],
    }],
  });

  palette.on("insert", async values => {
    await palette.hide();

    let message: string;

    try {
      await session.doc.call("Activate");

      const coordinates = await session.utility.call<
        [number, number, number]
      >(
        "GetPoint",
        new APoint(0, 0, 0),
        "\nSelecciona el punto de inserción: ",
      );

      const origin = new APoint(coordinates);

      const rectangle = await session.model.addPolyline(
        [
          origin,
          origin.add([values.width, 0, 0]),
          origin.add([values.width, values.height, 0]),
          origin.add([0, values.height, 0]),
        ],
        true,
      );

      await session.doc.call("Regen", 1);

      const handle = await rectangle.get<string>("Handle");
      message = `Rectángulo creado. Handle: ${handle}`;

      console.log(message, {
        insertionPoint: origin.toArray(),
        width: values.width,
        height: values.height,
      });
    } catch (error) {
      message = "Inserción cancelada o fallida.";
      console.error(message, error);
    } finally {
      if (palette.isLive) await palette.show();
    }

    if (palette.isLive) {
      await palette.update({
        controls: { status: { text: message } },
      });
    }
  });

  palette.onError(error => console.error(error));

  try {
    await palette.show();
    await palette.waitForClose();
  } finally {
    await palette.dispose();
  }
} finally {
  await cad.close();
}