FROM verdaccio/verdaccio:5

USER root
RUN npm install -g verdaccio-age-gate
USER verdaccio
