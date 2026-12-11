import {mapAssets} from './map-core.mjs';

export const materialKinds=Object.freeze(['信件','地图','照片','其他']);
export const materialLimit=200;
const hash=/^[a-f0-9]{64}$/;
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function validImageMaterials(materials){
  return materials===undefined||Array.isArray(materials)&&materials.length<=materialLimit&&
    new Set(materials.map(material=>material?.id)).size===materials.length&&materials.every(material=>
      material&&typeof material.id==='string'&&idPattern.test(material.id)&&
      typeof material.assetId==='string'&&hash.test(material.assetId)&&
      typeof material.title==='string'&&material.title.trim().length>0&&material.title.length<=120&&
      materialKinds.includes(material.kind)&&Number.isSafeInteger(material.createdAt)&&material.createdAt>=0&&
      Number.isInteger(material.width)&&material.width>=1&&material.width<=4096&&
      Number.isInteger(material.height)&&material.height>=1&&material.height<=4096&&material.width*material.height<=8000000);
}

export function projectImageAssets(state){
  return new Set([...mapAssets(state),...(state.imageMaterials||[]).map(material=>material.assetId)]);
}
