import {Planner} from './motor.mjs?v=grabacion-1';

let planner;
self.onmessage = ({data:{id,op,value}}) => {
  try {
    let result;
    switch (op) {
      case 'load':
        planner = new Planner(value);
        result = true;
        break;
      case 'places': result = planner.byPlaces(value); break;
      case 'distance': result = planner.byDistance(value); break;
      default: throw new Error('Operación no disponible.');
    }
    self.postMessage({id,result});
  } catch (error) {
    self.postMessage({id,error:error.message});
  }
};
