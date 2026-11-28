from detection.draw import annotate


def detect_image(model, image):
    return annotate(model, image)
